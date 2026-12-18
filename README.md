# Rumbo

*Tu operación, bajo control.*

Rumbo es una aplicación de Windows para organizar entregas, consultar recorridos y mantener al día la documentación de la flota. El equipo comparte los datos a través de un servidor Flask con SQLite en la red local.

## Qué incluye la versión 1.1.7

- **Inicio** permite armar la flota del día, ordenar paradas y registrar retiros en fábrica. El mapa muestra calles o imágenes satelitales.
- **Clientes** permite buscar, editar e importar registros. Al cambiar una dirección se actualizan las paradas del cliente en todas las fechas guardadas.
- **Vehículos** reúne el historial de service, los vencimientos de VTV y seguro, los avisos y la exportación de fichas en PDF.
- **Usuarios** tiene perfiles de administrador, operador y espectador.

## Cómo está organizado

| Archivo o carpeta | Contenido |
| --- | --- |
| `index.html` | Interfaz y lógica que se empaquetan con la aplicación |
| `server.py` | API, sesiones, permisos e inicialización de SQLite |
| `desktop/` | Cliente WinForms con WebView2, instalador MSI y actualizador |
| `assets/` | Ícono de Rumbo para Windows |
| `verify-*.cjs` y `verify_vehicle_roles.py` | Pruebas con datos ficticios |

## Entorno de desarrollo

El repositorio contiene el código fuente. La base de producción, las credenciales, la clave privada de firma y los instaladores quedan fuera de Git.

### 1. Iniciar un servidor de prueba

Desde PowerShell 7, en la raíz del proyecto, prepará Python y las dependencias.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe server.py --crear-admin
.\.venv\Scripts\python.exe server.py
```

La base se inicializa vacía, sin usuarios, contraseñas, clientes ni recorridos. El comando `--crear-admin` es un paso local opcional para habilitar el primer acceso. Pide el nombre y la contraseña en la consola y solo funciona si aún no hay usuarios. Para iniciar la base vacía, omití esa línea. Usá una red de prueba de confianza, ya que el servidor escucha en el puerto 5000 de todas las interfaces.

### 2. Compilar el cliente en Windows

Consultá los requisitos y las rutas de WiX y WebView2 en la [guía para Windows](desktop/README.md). Desde otra sesión de PowerShell, definí `RUMBO_GEOAPIFY_KEY` y `RUMBO_CARTO_KEY` para los proveedores de mapas. Las claves se incorporan al cliente durante la compilación. Utilizá claves restringidas y adecuadas para aplicaciones de escritorio.

```powershell
npm.cmd ci --prefix desktop --ignore-scripts --no-audit --no-fund
.\desktop\build.ps1
if (!(Test-Path -LiteralPath 'index(1).html')) {
    Copy-Item -LiteralPath '.rumbo-build\acceso.html' -Destination 'index(1).html'
}
```

El instalador se genera en `dist/Instalar-Rumbo.msi`. El cliente apunta a `http://127.0.0.1:5000/` para pruebas en una sola PC. Para otra red, configurá la misma dirección en `desktop/Release.cs` y `desktop/publicar.ps1` antes de compilar. Revisá también la ubicación de la página de acceso del servidor. Al ingresar por primera vez, configurá el depósito desde Rumbo.

### 3. Ejecutar las pruebas

```powershell
Get-ChildItem -Filter 'verify-*.cjs' | ForEach-Object { node $_.FullName }
.\.venv\Scripts\python.exe -B verify_vehicle_roles.py
```

## Actualizaciones

GitHub conserva el código. Las computadoras instaladas reciben las actualizaciones desde el servidor de la red local al abrir Rumbo. Para distribuir una nueva versión se necesita la cuenta de Windows que tiene la clave privada de publicación. El archivo `desktop/UpdatePublicKey.xml` contiene únicamente la clave pública de verificación.
