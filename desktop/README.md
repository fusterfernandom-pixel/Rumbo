# Rumbo para Windows

La instalación es por cuenta de Windows. Para equipos nuevos o con Rumbo 1.0.0, distribuí `dist/Instalar-Rumbo.msi` una vez por un canal interno de confianza. La guía para el personal está en `dist/Instalacion.txt`. El MSI inicial no tiene certificado Authenticode. Las actualizaciones posteriores llevan una firma propia de Rumbo.

## Funcionamiento

El ejecutable usa WinForms y Microsoft WebView2. Empaqueta la interfaz y sus bibliotecas en dos recursos internos y los presenta en el origen de la red local. Las rutas de la API, las cookies, la validación de origen y los permisos siguen a cargo del servidor existente. Las preferencias locales empiezan en un perfil de Windows propio, separado del navegador.

La dirección de red se define en `Release.cs` y en la comprobación final de `publicar.ps1`. El programa comprueba la instalación en Windows al arrancar. La API sigue aceptando clientes autenticados sin verificar la instalación.

Al abrir, el cliente consulta los primeros 1024 bytes de la página de acceso en la red local. Si encuentra una versión superior firmada, descarga el paquete que contiene esa página. Comprueba la firma RSA y la huella SHA-256 antes de iniciar el instalador auxiliar. El auxiliar espera el cierre del cliente, repite la verificación y ejecuta Windows Installer para el usuario actual. Al terminar, vuelve a abrir Rumbo sin repetir la consulta en ese mismo arranque.

Las comprobaciones no interrumpen una sesión abierta. Si no se puede consultar la publicación o el paquete está dañado, se conserva la versión actual. El registro de diagnóstico está en `%LOCALAPPDATA%\Rumbo\Updates\Actualizaciones.log`.

## Preparar una versión

1. Editar la interfaz original en `index.html` en la raíz del proyecto. No copiar ese archivo al servidor, porque volvería a activar la interfaz web.
2. Desde la raíz del proyecto y con la cuenta de Windows que tiene la clave de publicación, usar PowerShell 7, Node.js, .NET Framework 4.8, WebView2 SDK 1.0.2792.45 y WiX 3.14.1. Para cada versión nueva incrementar el número una sola vez. Conservar el UpgradeCode.

```powershell
npm.cmd ci --prefix desktop --ignore-scripts --no-audit --no-fund
npm.cmd version patch --prefix desktop --no-git-tag-version --ignore-scripts
.\desktop\build.ps1
.\desktop\publicar.ps1
```

Los parámetros opcionales `-Wix` y `-WebView` aceptan rutas a las carpetas de los binarios de WiX y del paquete NuGet de WebView2. La advertencia ICE91 es esperada al instalar por usuario dentro de LocalAppData.

3. Revisar el resultado de las pruebas de firma, versión e integridad y probar la versión en una PC antes de publicarla. Para poner la actualización a disposición de todos los clientes, ejecutar el siguiente comando sin volver a compilar.

```powershell
.\desktop\publicar.ps1 -Publicar
```

4. El comando valida el MSI, firma y verifica la versión, sustituye de forma atómica el aviso estático y comprueba la descarga desde la red. Si esa comprobación falla, recupera el aviso anterior. Reabrir Rumbo y comprobar la versión en el registro. Para corregir una versión distribuida, publicar la corrección con un número superior.

## Clave de publicación

La clave privada de firma `Rumbo.Desktop.Distribucion.v1` se creó como clave no exportable en el almacén de Windows de la cuenta que publicó la primera versión. Conservar el acceso a esa cuenta y al equipo. La clave pública se incluye en los ejecutables desde `desktop/UpdatePublicKey.xml`. Si se pierde la clave privada, se deberá distribuir manualmente otro instalador con una clave pública nueva.

## Página de acceso

La publicación sustituye el aviso local `index(1).html` junto a `server.py`. Para el primer arranque seguí las instrucciones del [README principal](../README.md). La página contiene el instalador firmado. Mantené el servidor dentro de la red autorizada.
