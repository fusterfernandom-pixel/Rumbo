using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("Rumbo")]
[assembly: AssemblyDescription("Tu operación, bajo control.")]
[assembly: AssemblyCompany("Rumbo")]
[assembly: AssemblyProduct("Rumbo")]

internal static class Program
{
    [DllImport("msi.dll", CharSet = CharSet.Unicode)]
    private static extern int MsiQueryProductState(string product);

    private static bool Installed()
    {
        const string key = @"HKEY_CURRENT_USER\Software\Rumbo\Desktop";
        string product = Registry.GetValue(key, "Product", null) as string;
        string path = Registry.GetValue(key, "Executable", null) as string;
        return !String.IsNullOrEmpty(product) && MsiQueryProductState(product) == 5
            && String.Equals(path, Application.ExecutablePath, StringComparison.OrdinalIgnoreCase);
    }

    [STAThread]
    public static void Main(string[] args)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        if (!Installed())
        {
            MessageBox.Show("Instalá Rumbo con Instalar-Rumbo.msi y abrilo desde Inicio o el escritorio.",
                "Rumbo para Windows", MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }

        bool first;
        using (var single = new Mutex(true, Release.MutexName, out first))
        {
            if (!first)
            {
                MessageBox.Show("Rumbo ya está abierto. Buscalo en la barra de tareas.", "Rumbo");
                return;
            }
            Application.Run(new RumboWindow(args.Length == 1 && args[0] == "--despues-de-actualizar"));
        }
    }
}

internal sealed class RumboWindow : Form
{
    // Keep the same origin as the existing Flask API for cookies and POST/PUT/DELETE.
    private const string Home = Release.Home;
    private const string Bundle = Home + ".rumbo/vendor.js";
    private WebView2 view;

    private readonly bool afterUpdate;

    internal RumboWindow(bool afterUpdate)
    {
        this.afterUpdate = afterUpdate;
        Text = "Rumbo";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        MinimumSize = new Size(800, 550);
        Size = new Size(1200, 800);
        BackColor = Color.FromArgb(11, 13, 10);
        WindowState = FormWindowState.Maximized;
        Shown += Initialize;
    }

    private async void Initialize(object sender, EventArgs args)
    {
        try
        {
            if (!afterUpdate)
            {
                using (var status = new Label {
                    Text = "Buscando actualizaciones de Rumbo…", TextAlign = ContentAlignment.MiddleCenter,
                    ForeColor = Color.FromArgb(198, 247, 74), Dock = DockStyle.Fill,
                    Font = new Font("Segoe UI", 14, FontStyle.Bold)
                })
                {
                    Controls.Add(status);
                    if (await UpdateClient.StartIfNewer(text => status.Text = text))
                    {
                        Close();
                        return;
                    }
                    if (IsDisposed) return;
                }
            }
            else Release.Log("Reapertura de Rumbo " + Assembly.GetExecutingAssembly().GetName().Version.ToString(3));
            string profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Rumbo", "WebView2");
            CoreWebView2Environment.SetLoaderDllFolderPath(Application.StartupPath);
            var environment = await CoreWebView2Environment.CreateAsync(null, profile);
            if (IsDisposed) return;
            view = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = BackColor, AllowExternalDrop = false };
            Controls.Add(view);
            await view.EnsureCoreWebView2Async(environment);
            if (IsDisposed) return;
            var core = view.CoreWebView2;
            var settings = core.Settings;
            settings.AreDevToolsEnabled = false;
            settings.AreDefaultContextMenusEnabled = false;
            settings.AreBrowserAcceleratorKeysEnabled = false;
            settings.IsStatusBarEnabled = false;
            settings.IsSwipeNavigationEnabled = false;
            settings.IsWebMessageEnabled = false;
            settings.AreHostObjectsAllowed = false;
            core.Profile.IsPasswordAutosaveEnabled = false;
            core.Profile.IsGeneralAutofillEnabled = false;

            core.NavigationStarting += (s, e) => { e.Cancel = e.Uri != Home; };
            core.NewWindowRequested += (s, e) => {
                e.Handled = true;
                // Only the map providers' legal links may leave the app on an explicit click.
                if (e.IsUserInitiated && (e.Uri == "https://www.openstreetmap.org/copyright"
                    || e.Uri == "https://carto.com/attributions")) Process.Start(e.Uri);
            };
            core.DownloadStarting += SaveReport;
            core.AddWebResourceRequestedFilter(Home, CoreWebView2WebResourceContext.Document);
            core.AddWebResourceRequestedFilter(Bundle, CoreWebView2WebResourceContext.Script);
            core.WebResourceRequested += (s, e) => {
                if (e.Request.Uri == Home)
                    e.Response = Resource(environment, "Rumbo.html", "text/html");
                else if (e.Request.Uri == Bundle)
                    e.Response = Resource(environment, "Vendor.js", "application/javascript");
            };
            core.Navigate(Home);
        }
        catch (Exception ex)
        {
            if (IsDisposed) return;
            MessageBox.Show(this, "No se pudo iniciar Rumbo. Verificá que Microsoft Edge WebView2 Runtime esté instalado.\n\n" +
                ex.Message, "Rumbo", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            Close();
        }
    }

    private static CoreWebView2WebResourceResponse Resource(CoreWebView2Environment env, string name, string type)
    {
        var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
        const string policy = "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; " +
            "img-src data: blob: https://basemaps.cartocdn.com https://services.arcgisonline.com; " +
            "connect-src 'self' https://router.project-osrm.org https://api.geoapify.com; base-uri 'none'; form-action 'none'";
        return env.CreateWebResourceResponse(stream, 200, "OK",
            "Content-Type: " + type + "; charset=utf-8\r\nCache-Control: no-store\r\n" +
            "Referrer-Policy: same-origin\r\nContent-Security-Policy: " + policy);
    }

    private void SaveReport(object sender, CoreWebView2DownloadStartingEventArgs e)
    {
        e.Handled = true;
        var ext = Path.GetExtension(e.ResultFilePath).ToLowerInvariant();
        if (ext != ".pdf" && ext != ".xlsx") { e.Cancel = true; return; }
        var deferral = e.GetDeferral();
        BeginInvoke(new Action(delegate {
            try
            {
                using (var dialog = new SaveFileDialog {
                    FileName = Path.GetFileName(e.ResultFilePath),
                    Filter = ext == ".pdf" ? "Documento PDF|*.pdf" : "Libro de Excel|*.xlsx",
                    DefaultExt = ext.Substring(1), RestoreDirectory = true, Title = "Guardar informe de Rumbo"
                })
                {
                    if (dialog.ShowDialog(this) == DialogResult.OK &&
                        String.Equals(Path.GetExtension(dialog.FileName), ext, StringComparison.OrdinalIgnoreCase))
                        e.ResultFilePath = dialog.FileName;
                    else e.Cancel = true;
                }
            }
            finally { deferral.Complete(); }
        }));
    }
}
