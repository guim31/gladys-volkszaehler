# Volkszähler

[Volkszähler](https://volkszaehler.org/) es el proyecto libre de lectura de
contadores muy usado en Alemania: [vzlogger](https://github.com/volkszaehler/vzlogger)
lee los contadores (un lector óptico en un contador inteligente SML, impulsos
S0, un contador de gas, sondas de temperatura…) y el middleware guarda los
valores en una base de datos. Esta integración lee la API JSON del middleware y
trae cada canal a Gladys: un dispositivo por canal, con su valor actual
(potencia, caudal, temperatura…) y, para los contadores de electricidad, calor,
gas y agua, la lectura del contador. La pestaña energía de Gladys puede usar
las lecturas eléctricas. Una escena puede reaccionar cuando un canal deja de
actualizarse, leer el consumo de un día o de un mes y añadir valores de Gladys
a Volkszähler; un widget del panel muestra los contadores de un vistazo.

Probada con la imagen Docker oficial volkszaehler/volkszaehler (con MariaDB),
con canales de cada tipo creados y valores añadidos por su API. Desarrollada
sin el hardware: sus comentarios son bienvenidos en
[las issues](https://github.com/guim31/gladys-volkszaehler/issues).

## Lo que necesita

- Gladys Assistant 5.2.0 o posterior.
- Un middleware Volkszähler accesible desde la máquina de Gladys: una Raspberry
  Pi con la imagen Volkszähler, una instalación clásica o la imagen Docker.
- Sus canales **públicos**, o sus UUID (sin usuario: el middleware no tiene
  autenticación).

La integración solo lee, salvo si usa la acción de escena «Añadir un valor a
Volkszähler»: entonces solo añade valores al canal que indique.

## Primeros pasos

### 1. Encontrar la dirección y los canales

Abra Volkszähler en un navegador y anote la dirección: `http://192.168.1.20`
para una Raspberry Pi, `http://192.168.1.20:8080` para la imagen Docker. Puede
pegar la dirección de la interfaz o del middleware (`…/middleware.php`): la
integración encuentra el middleware. El UUID de un canal está en sus detalles
(botón «i» de la lista de canales).

### 2. Configurar la integración

En Gladys, abra la página de configuración de la integración:

- **Dirección de Volkszähler**: la dirección anotada.
- **Canales que seguir**: UUID de canales o grupos, separados por comas. Un
  grupo trae todos sus canales, privados incluidos. Vacío: todos los canales
  públicos.
- **Canales de producción**: UUID de los canales que miden una producción
  (paneles solares, registro de inyección 2.8.0 de un contador inteligente).
  Gladys los cuenta como producción, no como consumo.
- **Intervalo de actualización**: de 10 segundos a 5 minutos, 30 segundos por
  defecto. Cada actualización es una sola petición para todos los canales.
- **Canal detenido tras**: un canal sin valor nuevo durante este tiempo se
  considera detenido (15 minutos por defecto, «Nunca» desactiva la
  comprobación).
- **Idioma de los nombres y mensajes**: idioma de los nombres de funciones, de
  las variables de escena y de los errores.

Pulse después **Probar la conexión**: lee el middleware e indica el número de
canales, de lecturas de contador, de canales detenidos y de UUID no
encontrados.

### 3. Añadir los dispositivos

Abra la pestaña **Descubrir** de la integración: hay un dispositivo por canal,
con el nombre de su título. Añada los que quiera. Si un canal recibe más tarde
un consumo inicial, el dispositivo aparece como modificado: pulse
**Actualizar** para añadir su lectura. Un canal renombrado conserva su primer
nombre en Gladys.

## Los dispositivos

Cada canal tiene una función **valor actual**, según el tipo de canal:

| Tipo de canal Volkszähler                       | En Gladys                               |
| ----------------------------------------------- | --------------------------------------- |
| Energía eléc. (impulsos S0, potencia), contador | Potencia en W (con signo)               |
| Tensión, corriente                              | Tensión, corriente                      |
| Gas (impulsos, sensor, contador)                | Caudal de gas en m³/h                   |
| Agua (impulsos, contador), caudal               | Caudal de agua en m³/h                  |
| Calor (impulsos, sensor, contador)              | Potencia térmica en W                   |
| Temperatura, humedad, presión                   | Temperatura, humedad, presión           |
| Velocidad del viento, iluminancia, CO2          | Velocidad, luz, CO2                     |
| Nivel de llenado                                | Volumen en litros                       |
| Sensor, contador (unidad a su elección)         | Según su unidad, genérico si no         |
| Frecuencia, horas de funcionamiento, otras      | Sensor genérico, la unidad en su nombre |

Los canales de electricidad, calor, gas y agua tienen además una **lectura del
contador**:

- para un contador que guarda su registro (un contador inteligente SML leído
  por vzlogger, tipo «electric meter», «gas meter»…), la última lectura misma,
  en cada actualización;
- para un canal de impulsos o de potencia, solo si el canal tiene un **consumo
  inicial** (configúrelo en las propiedades del canal, 0 si no lo conoce): el
  consumo inicial más todo lo contado desde el primer valor, cada 5 minutos,
  como la columna «total» de la interfaz. Agrupado por día como en la
  interfaz, el primer día del canal no se cuenta: un desfase constante, sin
  efecto en el consumo calculado por Gladys.

Una lectura eléctrica es un índice de energía en kWh, que la pestaña energía de
Gladys convierte en consumo y coste; con el canal en **Canales de producción**,
cuenta como producción. Las lecturas de gas y agua están en m³, el calor en kWh
(fuera de la pestaña energía, que lo facturaría como electricidad).

Un contador de impulsos no escribe nada mientras no pasa nada: su potencia baja
con el tiempo sin impulso (como máximo un impulso sobre el tiempo transcurrido
desde el último), como lo mostraría el contador, y nunca se considera detenido.
El último valor de otro canal **detenido** no se reenvía como si fuera
reciente. La insignia del dispositivo indica «local», e «inaccesible» mientras
el middleware no responde.

## Panel

El widget **Volkszähler** tiene dos ajustes:

- **Dispositivo (vacío: resumen)**: vacío, muestra el número de canales activos
  y detenidos, luego una fila por canal con su valor, los detenidos primero;
  con un dispositivo, su valor actual y su lectura en mosaicos en directo, el
  consumo del día y la hora de la última actualización;
- **Bloques de un dispositivo**: ocultar el consumo del día o la última
  actualización.

## Escenas

### Disparadores

**Canal Volkszähler detenido o de vuelta**: un canal no recibió valores nuevos
durante el plazo de **Canal detenido tras** (vzlogger parado, un lector caído
del contador), o vuelve a recibirlos. Filtros: el dispositivo y el cambio
(Detenido, Activo de nuevo). Variables: el canal, su UUID, el estado, los
minutos desde el último valor y el último valor. Nada se dispara al arrancar la
integración, solo con un cambio visto mientras funciona.

### Acciones

**Leer un consumo de Volkszähler**: el consumo de un contador en un periodo
(hoy, ayer, este mes, el mes pasado, este año), en kWh para la electricidad y
el calor, m³ para el gas, litros para el agua, tal como lo calcula el
middleware. Salidas: **Consumo** y **Unidad**, para las siguientes acciones de
la escena.

**Añadir un valor a Volkszähler**: añade ahora un número a un canal. Campos:
**UUID del canal** y **Valor** (una variable de escena, por ejemplo un valor
leído justo antes por «Obtener el valor de un dispositivo»). Salida:
**Añadido**. Cree antes el canal en Volkszähler (un «Sensor» con su unidad, por
ejemplo).

### Ideas de escenas

- **Informe diario**: cada mañana, «Leer un consumo de Volkszähler» (ayer) del
  contador, y un mensaje «Ayer: {{consumption}} {{unit}}».
- **Lector caído**: disparador «Canal Volkszähler detenido o de vuelta», cambio
  «Detenido» → mensaje «{{channel_name}} detenido desde hace {{minutes}} min».
- **Un sensor Zigbee en Volkszähler**: disparador en la temperatura de un
  sensor de Gladys, «Obtener el valor de un dispositivo», y luego «Añadir un
  valor a Volkszähler» en un canal sensor.

## Solución de problemas

- **«Volkszähler no responde»**: compruebe la dirección en un navegador desde
  una máquina de la misma red que Gladys. El contenedor de la integración no
  resuelve los nombres `.local`: use mejor la dirección IP.
- **«No hay middleware Volkszähler en esta dirección»**: la dirección abre otra
  página web. Pruebe `http://dirección/middleware.php/channel.json` en un
  navegador: debe responder una lista JSON.
- **No se encontró ningún canal**: haga públicos los canales en la interfaz, o
  introduzca sus UUID (o el de un grupo) en **Canales que seguir**.
- **Sin lectura en un canal de impulsos**: configure su consumo inicial y luego
  **Actualice** el dispositivo en la pestaña Descubrir.
- **Un canal aparece detenido aunque se actualiza**: los relojes de Gladys y del
  servidor Volkszähler difieren, o el canal se escribe con menos frecuencia que
  el plazo. Aumente **Canal detenido tras**.

## Límites

- Un solo middleware por instalación de la integración.
- El historial que ya está en Volkszähler no se importa en Gladys.
- Los canales virtuales y los de unidad libre son un sensor genérico cuando
  Gladys no conoce su unidad, sin lectura.
- El middleware no tiene autenticación: cualquiera en la red puede leerlo y
  añadir valores. Manténgalo en su red local.
- La lectura de un canal de impulsos se calcula sobre todo el historial,
  agrupado por día: en una base grande es la petición más pesada, por eso se
  hace cada 5 minutos y solo para los dispositivos añadidos.
