# Auditoría de arranque y compatibilidad en producción

Base de comparación `88abe21`, que incorpora los PR #118 y #119. Trabajo local en `fix/production-startup-compatibility`. Dominio público inspeccionado el 7 de diciembre de 2026: [mentirafc.com](https://mentirafc.com/).

## Fallos reproducidos

| Hallazgo | Reproducción y evidencia |
| --- | --- |
| Un módulo inexistente se sirve como HTML con estado exitoso | En el dominio público, `GET /assets/archivo-inexistente.js` devolvió 200, `Content-Type: text/html; charset=utf-8` y `Cache-Control: public, max-age=31536000, immutable`. La reescritura general termina en `index.html`. El navegador rechaza ese MIME como módulo y una caché puede conservar la respuesta para esa URL. En el build base con CSP real, se inyectó esa respuesta para el módulo de entrada y Chromium dejó `#root` vacío. |
| Web Vitals puede abortar el montaje | En el build base, se inyectó un `PerformanceObserver.observe` que lanza `TypeError` con una opción no soportada. Se registró la excepción y `#root` quedó vacío. `main.tsx` ejecutaba la observación antes de iniciar la hidratación y el montaje. La inyección demuestra el camino de falla, sin atribuirlo a un navegador o versión concretos. |
| La dependencia de `AbortSignal.throwIfAborted` provoca el fallback de Home | Se quitó ese método en una sesión Chromium con el build base. Con Sanity simulado y disponible, la portada mostró el error de bootstrap. Vite transpila sintaxis, pero no proveía ese método del navegador. |
| El editor y Analytics eran dependencias del arranque público | El HTML público precargaba `dashboard-editor` y `analytics`. Con las mismas variables ficticias y el manifiesto de Vite, se identificaron `react/jsx-runtime` y `use-sync-external-store` dentro del chunk del editor, y los módulos CJS de React dentro de Analytics. Los grupos manuales arrastraban dependencias compartidas a chunks de funciones diferidas. |

Estas pruebas establecen mecanismos que explican una pantalla vacía con HTTP 200. La atribución de incidentes individuales a una URL cacheada, una versión de iOS, un bloqueador o un error de red requiere datos del dispositivo afectado. El dominio público actualmente renderiza en las comprobaciones descritas abajo.

## Producción, caché y CSP

- `mentirafc.vercel.app` redirige con 307 al dominio público. En `/` y `/noticias` se observó HTML revalidable con `public, max-age=0, must-revalidate`. El módulo de entrada real devolvió `application/javascript` y caché de un año con `immutable`. Los scripts clásicos sin hash eran revalidables.
- La CSP HTTP observada coincidió con el valor de `web/vercel.json`, incluidos `script-src 'self'`, los orígenes de Vercel permitidos para scripts, `trusted-types default`, `require-trusted-types-for 'script'` y `upgrade-insecure-requests`. El dominio también devolvió `X-Content-Type-Options: nosniff`. La política CSP queda idéntica en esta rama.
- El build local E2E se sirve por HTTPS con los encabezados del repositorio. WebKit actualiza las solicitudes de scripts al usar la misma CSP sobre HTTP local, por lo que probar solo con Vite Preview en HTTP distorsiona el resultado. La excepción de confianza del certificado está acotada al certificado autofirmado del servidor de prueba. El smoke público mantiene la validación TLS.
- La política predeterminada de Trusted Types permite rutas de scripts exactas. La prueba comprueba una URL de Analytics aceptada y una URL fuera de la lista rechazada donde el navegador implementa Trusted Types. Los scripts clásicos se cargan con etiquetas del HTML y la recuperación no inyecta ni HTML ni URLs de scripts dinámicamente. El `createHTML` de la política existente sigue siendo permisivo por compatibilidad. Esa directiva por sí sola carece de función de sanitización.
- El cambio de reescritura separa rutas SPA de API y archivos estáticos, incluyendo `/assets`, y conserva IDs públicos con puntos en subrutas. Se conservó la caché inmutable para nombres con hash de Vite. El compilador `@vercel/routing-utils` aceptó los patrones. El servidor local confirmó un 404 sin HTML para un asset ausente. La respuesta efectiva de Vercel para un hash ausente, incluido su encabezado después del cambio, queda pendiente de verificar cuando exista un preview de esta rama.

## Cambios implementados

| Área | Comportamiento y archivos |
| --- | --- |
| Recuperación antes de React | `web/index.html` contiene el aviso, el enlace de reintento y una salida independiente de scripts mediante CSS a los 15 s. Con JavaScript desactivado, el aviso se ve de inmediato. `web/public/startup-recovery.js` detecta errores de módulo observables, comparte con `lazyWithReload.ts` el guard de una sola recarga automática por pestaña y respeta el modo sin conexión o el almacenamiento denegado. El temporizador complementa la salida CSS y `App.tsx` oculta el aviso cuando React renderiza el contenedor principal. |
| Compatibilidad | Se fijó el objetivo de Vite 8 para sintaxis JS en Chromium y Edge 111, Firefox 114 y Safari e iOS 16.4. La referencia CSS de Tailwind 4 incluye Chromium 111, Firefox 128 y Safari e iOS 16.4. El mínimo CSS prevalece para soporte visual completo en Firefox. Se reemplazó el método `AbortSignal.throwIfAborted` por un helper compatible que preserva cancelación y motivo, incluso sin la API `reason` para los deadlines internos. Se verificó acceso opcional a `requestIdleCallback`, `cancelIdleCallback` y tipos de métricas. No se agregó un paquete de polyfills. |
| Grafo de módulos | `vite.config.js` reemplaza el agrupamiento manual amplio por grupos acotados de React y validación sin arrastre recursivo. El resto usa división automática de Rolldown. Se preservaron imports dinámicos, precarga de módulos y precarga prioritaria de la imagen de portada. Con autenticación y telemetría configuradas con datos ficticios, el cierre de imports estáticos del documento pasó de 20 archivos y 404.974 bytes gzip a 15 y 209.897 bytes gzip, una reducción del 48 %. No se detectaron ciclos en el cierre estático emitido de entrada en ambos builds. La suite verifica el grafo, la exclusión de SDK opcionales y el límite de 220 KiB gzip. La medición excluye CSS e imágenes y no equivale a una medición de LCP. |
| Servicios secundarios | `main.tsx` inicia el bootstrap antes de programar Sentry y de importar Web Vitals. `reportWebVitals.ts` ignora tipos de observación incompatibles y `errorLogger.ts` consume fallos del SDK. Analytics y Speed Insights quedan fuera del grafo estático y conservan sus límites locales de error. El SDK de Supabase sigue siendo una dependencia estática. Su consulta de sesión continúa en segundo plano y las rutas protegidas preservan sus controles. |
| Sanity | `sanityFetch.ts` distingue los rechazos de transporte de `fetch` de respuestas HTTP, errores GROQ y cancelación. `client.ts` y `home.service.ts` mantienen la API directa como primera fuente y permiten un único intento al CDN publicado cuando falla el transporte. El CDN tiene hasta 2,5 s dentro del plazo compartido de 8 s. `getRouteInitialData.ts` y `useHomeData.ts` evitan duplicar reintentos. Los checks de solo lectura devolvieron 200 y CORS válido para el dominio desde ambos hosts. La respuesta CDN de prueba indicó TTL de 60 s y `stale-if-error=3600`, por lo que el contenido de respaldo puede estar rezagado. |
| Automatización | `web/e2e/bootstrap-resilience.mjs` valida el build con fixtures, caché fría, usuarios anónimos, JS deshabilitado, scripts bloqueados, dependencias inexistentes o con MIME incorrecto, red lenta, Sentry y CSP. `web/e2e/production-smoke.mjs` verifica contenido visible en portada y noticias, CSP y respuesta de módulos en contextos anónimos. `ci.yml` incorpora un job por motor. `production-smoke.yml` programa el smoke diario y permite ejecutarlo manualmente. |

Referencias de compatibilidad. [Objetivos de build de Vite](https://vite.dev/config/build-options#build-target) y [navegadores compatibles con Tailwind CSS 4](https://tailwindcss.com/docs/compatibility).

El aviso visual se limita a la falla de arranque. Ante una interrupción que bloquee también el documento o sus estilos, la página no puede controlar lo que muestra el navegador.

## Validación

```bash
pnpm --dir web check
BROWSER_ENGINE=chromium pnpm --dir web test:e2e
BROWSER_ENGINE=firefox pnpm --dir web test:e2e
BROWSER_ENGINE=webkit pnpm --dir web test:e2e
pnpm --dir web test:smoke
git diff --check
```

El smoke se ejecutó contra el deployment existente, mientras que la suite de compatibilidad usa el build local de la rama. WebKit de Playwright comprueba el motor en Linux. La suite no sustituye la validación en un iPhone real con Safari 16.4. La configuración se validó localmente y queda pendiente la ejecución remota de GitHub Actions. No se modificaron DNS, hosting ni configuración de producción.


| Verificación | Resultado local |
| --- | --- |
| Lint, typecheck, Vitest y build web | Aprobados con Node 22 y pnpm 10.34.1. Vitest ejecutó 569 pruebas en 125 archivos. |
| Build de producción local con CSP de producción | 13 escenarios aprobados en cada motor, 39 en total. Chromium 156, Firefox 159 y WebKit 27.2. |
| Compatibilidad histórica | Chromium 112 aprobó tres escenarios seleccionados de CSP y APIs opcionales, red lenta con caché fría y estabilidad del carrusel en móvil. |
| Smoke de producción | Portada y noticias renderizadas en los tres motores. En Firefox se usaron perfiles temporales anónimos con la CA del proxy de este entorno importada. |
| Configuración | Rutas y encabezados compilados con `@vercel/routing-utils`, YAML parseado y `git diff --check` aprobado. |

El build sigue avisando sobre un chunk grande del editor, fuera de la entrada pública. Studio quedó fuera de la verificación porque los cambios de código pertenecen a web.
