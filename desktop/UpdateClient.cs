using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Reflection;
using System.Text;
using System.Threading.Tasks;

internal static class UpdateClient
{
    private static async Task<string> Download(bool headerOnly)
    {
        var handler = new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false, UseProxy = false };
        using (var http = new HttpClient(handler))
        using (var request = new HttpRequestMessage(HttpMethod.Get, Release.Home))
        {
            http.Timeout = TimeSpan.FromSeconds(headerOnly ? 3 : 25);
            http.MaxResponseContentBufferSize = headerOnly ? Release.HeaderSize : 2 * Release.MaximumSize;
            if (headerOnly) request.Headers.Range = new RangeHeaderValue(0, Release.HeaderSize - 1);
            using (var response = await http.SendAsync(request))
            {
                if (response.StatusCode != (headerOnly ? HttpStatusCode.PartialContent : HttpStatusCode.OK))
                    throw new InvalidDataException("Respuesta inesperada.");
                return Encoding.ASCII.GetString(await response.Content.ReadAsByteArrayAsync());
            }
        }
    }

    internal static async Task<bool> StartIfNewer(Action<string> status)
    {
        try
        {
            var current = Assembly.GetExecutingAssembly().GetName().Version;
            try { RemovePreviousJobs(current); }
            catch (Exception error) { Release.Log("Limpieza pendiente. " + error.Message); }
            var release = Release.Parse(await Download(true));
            if (!release.NewerThan(current))
            {
                Release.Log("Versión instalada " + current.ToString(3) + ". Sin novedades.");
                return false;
            }
            status("Descargando Rumbo " + release.Version + "…");
            var data = release.Decode(await Download(false));
            string folder = Directory.CreateDirectory(Path.Combine(Release.Root, "job-" + Guid.NewGuid().ToString("N"))).FullName;
            File.WriteAllBytes(Path.Combine(folder, "Rumbo.msi"), data);
            File.WriteAllText(Path.Combine(folder, "Release.txt"), release.Header, Encoding.ASCII);
            var worker = Path.Combine(folder, "Actualizar.exe");
            using (var source = Assembly.GetExecutingAssembly().GetManifestResourceStream("Actualizar.exe"))
            using (var output = new FileStream(worker, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                source.CopyTo(output);
            Release.Log("Actualización verificada " + current.ToString(3) + " a " + release.Version);
            using (var self = Process.GetCurrentProcess())
            using (var child = Process.Start(new ProcessStartInfo(worker, self.Id.ToString()) {
                UseShellExecute = false, WorkingDirectory = folder
            })) return child != null;
        }
        catch (Exception ex)
        {
            Release.Log("Se conserva la versión instalada. " + ex.GetType().Name + " " + ex.Message);
            return false;
        }
    }

    private static void RemovePreviousJobs(Version current)
    {
        if (!Directory.Exists(Release.Root)) return;
        foreach (string folder in Directory.GetDirectories(Release.Root, "job-*"))
        {
            Guid id;
            if (!Guid.TryParseExact(Path.GetFileName(folder).Substring(4), "N", out id)) continue;
            try
            {
                if ((File.GetAttributes(folder) & FileAttributes.ReparsePoint) != 0) continue;
                if (Directory.GetCreationTimeUtc(folder) > DateTime.UtcNow.AddHours(-1)) continue;
                File.Delete(Path.Combine(folder, "Actualizar.exe"));
                // Keep the active MSI available to Windows Installer for repairs.
                string header = Path.Combine(folder, "Release.txt");
                if (File.Exists(header) && new FileInfo(header).Length <= Release.HeaderSize &&
                    File.ReadAllText(header).StartsWith("<!--RUMBO-DESKTOP-MSI/1 " + current.ToString(3) + " ", StringComparison.Ordinal))
                    continue;
                foreach (string item in new[] { "Release.txt", "Rumbo.msi" })
                    File.Delete(Path.Combine(folder, item));
                Directory.Delete(folder, false);
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }
}
