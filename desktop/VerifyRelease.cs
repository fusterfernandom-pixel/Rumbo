using System;
using System.IO;
using System.Security.Cryptography;

internal static class VerifyRelease
{
    private static void Reject(Action action)
    {
        try { action(); }
        catch (InvalidDataException) { return; }
        catch (CryptographicException) { return; }
        throw new Exception("Se aceptó una actualización inválida.");
    }

    public static void Main()
    {
        var page = File.ReadAllText("publicacion.html");
        var prefix = page.Substring(0, Release.HeaderSize);
        var release = Release.Parse(prefix);
        if (!release.NewerThan(new Version(1, 0, 0, 0)) ||
            release.NewerThan(new Version(release.Version.ToString() + ".0")) ||
            release.NewerThan(new Version(255, 255, 65535, 0)))
            throw new Exception("Comparación de versiones incorrecta.");
        var bytes = release.Decode(page);
        using (var existing = File.OpenRead(@"..\dist\Instalar-Rumbo.msi")) release.Verify(existing);
        Reject(() => Release.Parse(prefix.Replace(release.Version.ToString(), "9.9.9")));
        Reject(() => Release.Parse(prefix.Replace(release.Hash, new string('A', 64))));
        Reject(() => Release.Parse("<html></html>"));
        bytes[128] ^= 1;
        Reject(() => release.Verify(new MemoryStream(bytes)));
        Reject(() => release.Decode(page.Substring(0, page.Length / 2)));
        Console.WriteLine("OK firma, contenido, actualización, versión actual, rechazo de retroceso, cambio de versión, corrupción y truncamiento.");
    }
}
