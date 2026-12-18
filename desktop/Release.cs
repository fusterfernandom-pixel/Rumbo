using System;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

// This code runs in both the desktop application and the installer handoff.
internal sealed class Release
{
    internal const string Home = "http://127.0.0.1:5000/";
    internal const string MutexName = @"Local\Rumbo.Desktop.215FE83E";
    internal const int HeaderSize = 1024;
    internal const int MaximumSize = 16 * 1024 * 1024;
    internal const string Payload = "<!--RUMBO-MSI-BASE64:";
    internal static readonly string Root = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Rumbo", "Updates");
    internal readonly Version Version;
    internal readonly int Size;
    internal readonly string Hash;
    internal readonly string Header;

    private Release(Match m)
    {
        Header = m.Value;
        Version = Version.Parse(m.Groups["version"].Value);
        Size = int.Parse(m.Groups["size"].Value, CultureInfo.InvariantCulture);
        Hash = m.Groups["hash"].Value;
        if (Size < 1 || Size > MaximumSize || Version.Major > 255 || Version.Minor > 255 || Version.Build > 65535)
            throw new InvalidDataException("Versión o tamaño fuera de rango.");
    }

    internal static Release Parse(string prefix)
    {
        var m = Regex.Match(prefix,
            @"<!--(?<signed>RUMBO-DESKTOP-MSI/1 (?<version>[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,5}) (?<size>[0-9]{1,8}) (?<hash>[A-F0-9]{64})) (?<signature>[A-Za-z0-9+/]{512})-->");
        if (!m.Success) throw new InvalidDataException("No hay una publicación válida.");
        using (var key = new RSACng())
        using (var reader = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("UpdatePublicKey.xml")))
        {
            key.FromXmlString(reader.ReadToEnd());
            if (!key.VerifyData(Encoding.ASCII.GetBytes(m.Groups["signed"].Value),
                Convert.FromBase64String(m.Groups["signature"].Value), HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1))
                throw new CryptographicException("Firma incorrecta.");
        }
        return new Release(m);
    }

    internal bool NewerThan(Version installed)
    {
        return Version > new Version(installed.Major, installed.Minor, installed.Build);
    }

    internal void Verify(Stream data)
    {
        using (var sha = SHA256.Create())
        {
            if (data.Length != Size || BitConverter.ToString(sha.ComputeHash(data)).Replace("-", "") != Hash)
                throw new InvalidDataException("El archivo está incompleto o fue modificado.");
        }
    }

    internal byte[] Decode(string html)
    {
        int start = html.IndexOf(Payload, StringComparison.Ordinal);
        if (start < 0) throw new InvalidDataException("Falta el instalador.");
        start += Payload.Length;
        int length = html.IndexOf("-->", start, StringComparison.Ordinal) - start;
        if (length != 4 * ((Size + 2) / 3)) throw new InvalidDataException("Descarga incompleta.");
        var bytes = Convert.FromBase64String(html.Substring(start, length));
        using (var buffer = new MemoryStream(bytes, false)) Verify(buffer);
        return bytes;
    }

    internal static void Log(string text)
    {
        try
        {
            Directory.CreateDirectory(Root);
            var file = Path.Combine(Root, "Actualizaciones.log");
            string line = DateTime.Now.ToString("s") + "  " + text + Environment.NewLine;
            if (File.Exists(file) && new FileInfo(file).Length > 128 * 1024) File.WriteAllText(file, line);
            else File.AppendAllText(file, line);
        }
        catch (Exception) { /* Logging must not prevent startup. */ }
    }
}
