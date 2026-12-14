# Guía de Prueba — SelloMX

## 1. Requisitos previos
- Navegador moderno (Chrome, Safari, Firefox o Edge) en computadora o teléfono móvil.
- Aplicación bancaria en México con CoDi® habilitado si deseas probar un cobro real de `$0.01 MXN`.
- **Privacidad:** utiliza únicamente alias o teléfonos de prueba propios o ficticios (por ejemplo `5500000001`). No ingreses datos personales ni CURPs reales de terceros.

## 2. Recorrido interactivo guiado (5 pasos)
Al abrir la aplicación web, la barra superior **Recorrido interactivo de prueba** muestra los 5 pasos principales y se actualiza automáticamente conforme los completas:

### Paso 1: Activar protección y llave de respaldo (`Oficina · Dueño`)
1. En **Seguridad y respaldos**, elige el giro del negocio (por ejemplo *Restaurantes, cafeterías y reparto propio*).
2. Ingresa un identificador de prueba (`5500000001`), el nombre de tu sucursal, una contraseña de al menos 8 caracteres y un **PIN silencioso de emergencia** (por ejemplo `9999`).
3. Acepta el **Aviso de Privacidad (LFPDPPP)** y pulsa **Activar protección y crear llave de respaldo**.
4. El navegador genera localmente una llave cifrada (`PBKDF2-SHA256 + AES-256-GCM`) que nunca sale de tu dispositivo. Pulsa **Descargar** para guardar tu archivo `.sellokey` o **Imprimir hoja** como respaldo físico.

### Paso 2: Conectar un celular de reparto o caja (sin exponer la llave maestra)
1. En **Conectar celular de repartidor o cajero**, escribe una etiqueta (por ejemplo `Repartidor Ruta 01`), confirma con tu contraseña de respaldo y pulsa **Crear acceso para celular de calle**.
2. Pulsa **Copiar código de acceso**.
3. Cambia en el menú lateral al perfil **Celular de reparto o caja**, pega el código y pulsa **Conectar celular**. Este perfil opera únicamente dentro del tope autorizado por la oficina y nunca tiene acceso a la llave maestra `.sellokey`.

### Paso 3: Emitir y confirmar un cobro CoDi® de `$0.01 MXN` (Confirmación ciega y Corte CEP)
1. En **Cobros e historial**, elige **Código QR** (o **Aviso al celular** a 10 dígitos), selecciona **`$0.01`** y pulsa **Crear cobro CoDi (6 minutos)** (QR dinámico por transacción contra calcomanías falsas en mostrador).
2. Escanea el QR desde tu aplicación bancaria CoDi® y confirma el pago de `$0.01 MXN`.
3. En segundos, el backend valida la firma del webhook de Pey y actualiza la vista en vivo a **Cobro confirmado · Puedes entregar** (confirmación ciega para empleados sin mostrar saldos ni banca), registrando la **Clave Banxico (CEP)** en **Historial de cobros verificados**.
4. Pulsa **Revisar comprobantes** para validar en vivo la integridad criptográfica de toda la bitácora, o **Descargar corte CEP (CSV)** para obtener tu reporte listo para contabilidad y **CFDI 4.0 (forma de pago `03`)**.

### Paso 4: Escudo contra pagos repetidos
- Si un mismo código QR vigente recibe un segundo pago antes de expirar, SelloMX detiene la operación como **Pago repetido detenido · No entregar dos veces**, previene entregas duplicadas y abre un registro en **Pagos repetidos por revisar** con la clave CEP para devolución bancaria.

### Paso 5: Bloqueo de emergencia (Kill-Switch) y recuperación
1. Regresa al perfil **Oficina (Dueño)** → **Seguridad y respaldos**.
2. Introduce tu contraseña de respaldo en **Bloqueo de emergencia (Kill-Switch)** y pulsa **Bloquear celulares y cobros ahora**.
3. Todos los celulares vinculados y cobros activos pasan de inmediato a estado **Bloqueada por emergencia** e impiden nuevos cobros.
4. *(Opcional)* Selecciona **¿Perdiste tu llave de respaldo?** para consultar las 3 vías de recuperación directa con tu cuenta y equipo (persona de confianza, validación bancaria de `$0.01 MXN` o hoja impresa).
