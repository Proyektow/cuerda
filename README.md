# CUERDA · Instrumento Mecánico M-74

Aplicación web progresiva (PWA) mobile-first, 100 % local-first y offline (sin servidores, cuentas ni telemetría externa), diseñada como instrumento táctil mecánico de precisión para personas con TDAH o sobrecarga nerviosa.

Su interfaz evita cualquier métrica culpabilizadora o estética genérica de bienestar: toda la interacción reproduce mecanismos físicos de relojería suiza e instrumentación industrial de los años 70 en HTML5 Canvas HiDPI y síntesis acústica procedural por Web Audio API.

## Seis mecanismos táctiles

1. **Volante de Inercia y Freno Magnético (`VOLANTE`)**
   Rueda exterior dentada de 36 dientes con física rotacional real, trinquete superior sonoro y pulso háptico. Si detecta giro nervioso sostenido (> 3 s), acopla progresivamente un freno magnético por corrientes parásitas durante 45 segundos para acompañar el ritmo hasta ~55–60 clics/min sin instrucciones verbales.

2. **Muelle Espiral contra la Ceguera Temporal (`MUELLE`)**
   Conmutador físico superior para dar cuerda manualmente en sentido horario (5 minutos por vuelta, hasta 60 minutos). Al soltar, el dial se desenrolla en tiempo real mediante escape mecánico sin cuenta atrás numérica visible. Un toque en el centro clava un alfiler de cobre para señalar distracciones sin reiniciar el ciclo. Al concluir, suena una campana de latón sintetizada por FM.

3. **Cuerdas de Descarga Multitáctil**
   Apoyar 2 o 3 dedos simultáneamente sobre la esfera (o `Shift + arrastre` en escritorio) tensa cuerdas armónicas de cobre entre las yemas. Al separar los dedos más allá del umbral de ruptura, las cuerdas se quiebran con un chasquido seco y una onda expansiva silenciosa.

4. **Obturador Vertical de Ruido Marrón (`RUIDO`)**
   Corredera lateral con lámina de latón (`0`–`10`) y tres texturas generadas en tiempo real: `MARRÓN` (integración browniana a `-6 dB/oct`), `LLUVIA` (ruido rosa filtrado con micro-gotas) y `MAQUIN.` (zumbido rotatorio amortiguado). El botón `GIRO` permite modular la frecuencia de corte inclinando el teléfono.

5. **Perforadora de Pensamientos en Bucle (`APARCAR BUCLE`)**
   Ranura superior que extrae tarjetas perforadas de papel marfil (máx. 100 caracteres) para aparcar impulsos o ideas intrusivas con troquelado mecánico. La bóveda (`[NN]`) permite revisarlas y rasgarlas lateralmente para descartarlas.

6. **Interruptor de Ancla de 90 Segundos (`ANCLA 90s`)**
   Interruptor basculante Naranja Señal que oscurece la carcasa a modo túnel para fijar una única micro-acción de arranque y encender un filamento térmico de 90 segundos sin dígitos ni reloj.

## Rollo de Sismógrafo y Ficha PNG

La pestaña inferior `SISMÓGRAFO` despliega un rollo continuo de papel milimetrado que registra trazos de descarga, bloques de cuerda, alfileres de cobre, rupturas y anclas sin puntuaciones. El botón `IMPRIMIR FICHA` genera una lámina vertical (`1080x1920` PNG) lista para guardar o compartir.

## Arquitectura modular y ejecución local

```text
src/
├── main.js                   # Orquestador del chasis, obturador y giroscopio
├── core/mechanism.js         # Motor físico (volante, freno, muelle, cuerdas)
├── render/instrumentCanvas.js# Renderizado HiDPI a 60 fps en Canvas 2D
├── audio/mechAudio.js        # Síntesis procedural 100 % Web Audio API + háptica
├── storage/vaultDB.js        # Persistencia offline en IndexedDB
├── styles/instrument.css     # Estética de hardware industrial y layout 100dvh
└── ui/
    ├── punchCards.js         # Ranura superior, perforación y rasgado
    ├── anchorMode.js         # Modo túnel Ancla 90s
    └── seismograph.js        # Rollo continuo y exportador PNG 1080x1920
```

### Desarrollo y compilación

```bash
npm install
npm run dev
npm run build
```

Configurado con `base: './'`, Service Worker (`public/sw.js`) y manifiesto PWA (`public/manifest.json`) para instalación directa desde GitHub Pages (HTTPS).
