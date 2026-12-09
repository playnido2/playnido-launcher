# Enlaces de afiliado de Playnido

Playnido ya pone el código de afiliado en los enlaces que abre (tiendas del comparador, webs de claves, Twitch…), lo respeta si el
enlace ya trae el de otro, y se puede apagar en **Ajustes → Enlaces de afiliado**. Lo único que falta es **darse de alta** en cada
programa y **pegar el código** en `lib/affiliate.js`. Mientras un código esté vacío, los enlaces de esa tienda salen tal cual.

Darse de alta lo tienes que hacer tú: cada programa pide aceptar su contrato, tus datos fiscales y cómo cobrar. Para casi todos te
pedirán una web: usa `https://playnido2.github.io/playnido/` y di que es un lanzador de juegos gratuito para Windows que enlaza a tiendas.

## Paso a paso

1. Date de alta en el programa (tabla de abajo).
2. Copia tu código o id del panel del programa.
3. Pégalo en `lib/affiliate.js`, en la línea de esa tienda: en `value: ''` (entre las comillas) o, si la tienda lleva `wrap`, el
   enlace de redirección que te dé su red con `{url}` donde va la dirección de la tienda.
4. `npm run pack` (y comprobar el asar, como siempre).

## Tiendas

| Tienda | Dónde darse de alta | Qué pegar en `lib/affiliate.js` | Cómo queda el enlace |
|---|---|---|---|
| Instant Gaming | En su web, pie de página → «Afiliación» | Tu nombre de afiliado en `value` | `…?igr=<nombre>` |
| Humble Bundle | https://www.humblebundle.com/partner (Humble Partner Program) | Tu nombre de partner en `value` | `…?partner=<nombre>` |
| GOG | Mitgo / Admitad (https://store.admitad.com): espacio «Playnido» verificado el 09-12-2026, GOG [CPS] WW solicitado el 09-12-2026 (pendiente) | El enlace de redirección (deeplink) de Admitad en `wrap`, con `{url}` en `ulp=` (p. ej. `https://ad.admitad.com/g/XXXX/?ulp={url}`) | Redirección de Admitad |
| Green Man Gaming | Mitgo / Admitad: Green Man Gaming WW (offer 29137) solicitado el 09-12-2026 (pendiente) | El deeplink de Admitad en `wrap`, con `{url}` en `ulp=` | Redirección de Admitad |
| Humble Bundle | Mitgo: Humble Bundle [CPS] WW (offer 111760) solicitado el 09-12-2026 (pendiente) | El deeplink de Admitad en `wrap` | Redirección de Admitad |
| PlayStation Store | Mitgo: PlayStation [CPS] Many Geos (offer 144645) solicitado el 09-12-2026 (pendiente) | El deeplink de Admitad en `wrap` | Redirección de Admitad |
| Ubisoft Store | Mitgo: Ubisoft Store Many GEOs (offer 33830) solicitado el 09-12-2026 (pendiente) | El deeplink de Admitad en `wrap` | Redirección de Admitad |
| Loaded | Mitgo: Loaded [CPS] WW (offer 28062) solicitado el 09-12-2026 (pendiente) | El deeplink de Admitad en `wrap` | Redirección de Admitad |

| Fanatical | Awin (publisher **3180989**, aceptado el 09-12-2026): en Fanatical Global (awinmid **118821**, ya puesto), solicitado el 09-12-2026 (pendiente) | Su número de anunciante (awinmid) en `awin('')` de la línea de Fanatical | Redirección de Awin |
| Key4Games | Awin: Key4Games (awinmid **131686**, ya puesto), solicitado el 09-12-2026 (pendiente) | Nada: ya está en `awin('131686')` | Redirección de Awin |

Quitadas (08-12-2026, por difíciles): Gamesplanet y Epic (piden miles de seguidores), GamersGate (ya no tiene programa), WinGameStore (cuenta + revisión de hasta 30 días), IndieGala (su página de afiliados no carga) y Amazon (no deja usarlo en programas de escritorio). Para recuperar una, se vuelve a poner su línea en `STORES`.

Steam, PlayStation, Xbox, Nintendo y Battle.net no tienen programa de afiliados para esto: sus enlaces salen siempre tal cual.

## Si la tienda da descuento a quien llega con tu código

Algunos programas dan un % de descuento al comprador. Ponlo en `ADJ` de `lib/affiliate.js` (p. ej. `ADJ.ig = { off: 3, fee: 0 }`) y el
comparador enseña el precio de verdad. Solo cuenta con el código puesto y los enlaces de afiliado activados.

## Aviso (lo piden todos los programas)

Playnido ya lo dice en Ajustes («Enlaces de afiliado», se puede apagar). Conviene añadir una línea en la web (`terms.html` o
`privacy.html` de Playnido-web): «Algunos enlaces a tiendas son de afiliado: si compras, la tienda paga una pequeña comisión a
Playnido, sin coste para ti. Se puede desactivar en Ajustes».
