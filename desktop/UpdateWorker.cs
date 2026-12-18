using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

// The MSI can replace all application files once the original process has exited.
internal static class UpdateWorker
{
    private static readonly string Client = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Rumbo.Desktop", "Rumbo.exe");

    [STAThread]
    private static void Main(string[] args)
    {
        int parentId;
        if (args.Length != 1 || !int.TryParse(args[0], out parentId)) return;
        Application.EnableVisualStyles();
        using (var window = new Form {
            Text = "Rumbo", StartPosition = FormStartPosition.CenterScreen,
            ClientSize = new Size(410, 94), FormBorderStyle = FormBorderStyle.FixedDialog,
            ControlBox = false, BackColor = Color.FromArgb(20, 23, 19)
        })
        {
            window.Controls.Add(new Label {
                Text = "Actualizando Rumbo…", TextAlign = ContentAlignment.MiddleCenter,
                ForeColor = Color.FromArgb(198, 247, 74), Font = new Font("Segoe UI", 13, FontStyle.Bold),
                Dock = DockStyle.Fill
            });
            window.Controls.Add(new ProgressBar { Dock = DockStyle.Bottom, Style = ProgressBarStyle.Marquee, Height = 5 });
            window.Shown += async delegate {
                try
                {
                    bool ready = await Task.Run(() => Apply(parentId));
                    if (ready) StartClient();
                }
                catch (Exception error)
                {
                    Release.Log("No se pudo aplicar la actualización. " + error.Message);
                    MessageBox.Show(window, "No se completó la actualización. Rumbo volverá a intentarlo la próxima vez que lo abras.",
                        "Rumbo", MessageBoxButtons.OK, MessageBoxIcon.Information);
                    if (File.Exists(Client)) StartClient();
                }
                finally { window.Close(); }
            };
            Application.Run(window);
        }
    }

    private static void StartClient()
    {
        try
        {
            using (Process.Start(new ProcessStartInfo(Client, "--despues-de-actualizar") {
                UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(Client)
            })) { }
        }
        catch (Exception error)
        {
            Release.Log("No se pudo reabrir Rumbo. " + error.Message);
            MessageBox.Show("Volvé a abrir Rumbo desde el escritorio.", "Rumbo");
        }
    }

    private static bool Apply(int parentId)
    {
        try
        {
            using (var parent = Process.GetProcessById(parentId))
                if (!parent.WaitForExit(15000)) { Release.Log("Rumbo sigue abierto. Actualización aplazada."); return false; }
        }
        catch (ArgumentException) { /* The launching process already exited. */ }
        using (var single = new Mutex(false, Release.MutexName))
        {
            try { if (!single.WaitOne(0)) return false; }
            catch (AbandonedMutexException) { /* The original process released its last handle on exit. */ }
            try
            {
                string folder = AppDomain.CurrentDomain.BaseDirectory;
                string file = Path.Combine(folder, "Rumbo.msi");
                var release = Release.Parse(File.ReadAllText(Path.Combine(folder, "Release.txt")));
                if (!release.NewerThan(AssemblyName.GetAssemblyName(Client).Version)) return true;
                // Prevent replacement between the integrity check and Windows Installer opening the file.
                using (var locked = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read))
                {
                    release.Verify(locked);
                    var command = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "msiexec.exe"),
                        "/i \"" + file + "\" /qn /norestart") { UseShellExecute = false, CreateNoWindow = true };
                    using (var install = Process.Start(command))
                    {
                        install.WaitForExit();
                        Release.Log("Windows Installer " + install.ExitCode + " para " + release.Version);
                        if (install.ExitCode != 0 && install.ExitCode != 3010)
                            throw new InvalidOperationException("Error de instalación " + install.ExitCode);
                    }
                }
                if (release.NewerThan(AssemblyName.GetAssemblyName(Client).Version))
                    throw new InvalidOperationException("Windows no activó la nueva versión.");
                return true;
            }
            finally { single.ReleaseMutex(); }
        }
    }
}
