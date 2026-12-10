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

Playnido ya lo dice en Ajustes («Enlaces de afiliado», se puede apagar) y, desde el 10-12-2026, también junto a las ofertas de la
Tienda (ficha de un juego y Tienda › Saldo): «Algunos enlaces son de afiliado: Playnido puede cobrar una comisión, sin coste para ti y
sin cambiar el orden», con un enlace para desactivarlos ahí mismo (revisión legal: LSSI art. 20 y Directiva Ómnibus, la publicidad
tiene que verse como tal donde se ve). Conviene añadir también una línea en la web (`terms.html` o `privacy.html` de Playnido-web):
«Algunos enlaces a tiendas son de afiliado: si compras, la tienda paga una pequeña comisión a Playnido, sin coste para ti. Se puede
desactivar en Ajustes».

## Precios de la Tienda y afiliados (revisión legal, 10-12-2026)

- **CheapShark ya no se usa**: su única condición es «you may not make use of our API if you use your own affiliate links for ANY of
  the stores we track», y Playnido pone los suyos. Los precios de las demás tiendas de PC los da ahora el servidor de Playnido
  (`server/worker.js`, `/v1/prices`), que los pide a IsThereAnyDeal y a la API de afiliados de Fanatical.
- **IsThereAnyDeal**: sus enlaces (`itad.link`) se abren tal cual, **sin** el código de Playnido: sus condiciones no dejan cambiarlos
  («You MUST NOT change provided data in any way. This means that you can't remove affiliate tags from the URLs»). Clave: se registra
  una app en https://isthereanydeal.com/apps/my/ y va como secreto del servidor (`ITAD_KEY`), nunca en la app.
- **Fanatical**: su *Affiliate Products API* (https://da.fanatical.com/docs/v1) da el precio por id de Steam y el enlace ya con el código
  de Awin de Playnido (`awinPublisherId=3180989`). Solo para afiliados: cuando Fanatical acepte a Playnido en Awin, pedir la clave a
  affiliates@fanatical.com (decir que se usa desde un servidor propio, con caché, para enseñar el precio en la app y enlazar a su ficha;
  sus condiciones no dejan dar el feed a terceros por una API pública) y ponerla como secreto del servidor (`FANATICAL_KEY`).
- **Instant Gaming**: ya no se leen precios de su web (su `robots.txt` no deja leer sus búsquedas). Sale como enlace, sin precio, con
  el código `igr`. Si su panel de afiliados da un feed o una API de precios, se podría pedir desde el servidor, como la de Fanatical.
- **Green Man Gaming, Humble…** (Mitgo): cuando acepten, mirar si dan un catálogo o feed de precios para afiliados.
