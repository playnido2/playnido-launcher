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

## Para que salgan los precios de las webs de claves

El servidor de Playnido lee cada 10 minutos, por trozos, el **feed de productos** de cada red (el catálogo de sus tiendas con precio y
con tu enlace de afiliado ya hecho) y la app enseña esos precios en la ficha de cada juego y en las tarjetas de la Tienda («desde 12,99 €
en Fanatical»), con tu enlace tal cual. Solo guarda tiendas **oficiales que venden ellas mismas** (Fanatical, Key4Games, Green Man Gaming,
Humble, GOG, Ubisoft, Gamesplanet, GamersGate, Voidu, WinGameStore, IndieGala, 2Game, GameBillet, AllYouPlay, DreamGame, Instant
Gaming); los mercados de vendedores (Eneba, Kinguin, G2A, Gamivo, K4G…) y los revendedores (Loaded/CDKeys…) se descartan aunque el feed
los traiga (lista en `server/worker.js`: `FEED_SHOPS` y `FEED_NEVER`). En las redes, pide feed **solo** de esas tiendas.

Todo se hace desde la carpeta `server` (los secretos no van nunca en la app ni en GitHub):

1. **Una vez**: `npx wrangler d1 execute playnido --remote --file migrate-feeds.sql` (las tablas de los feeds) y `npx wrangler deploy`.
2. **Awin** (Fanatical, Key4Games… cuando te acepten): en el panel de Awin, *Toolbox → Create-a-Feed* (feed de productos). Elige los
   anunciantes aceptados, formato **CSV** (con o sin gzip) y, como mínimo, las columnas `aw_deep_link`, `merchant_deep_link`,
   `aw_product_id`, `product_name`, `search_price`, `rrp_price`, `product_price_old`, `currency`, `merchant_name`, `merchant_category`,
   `category_name`, `in_stock` e `is_for_sale` (y, si las ofrece, las de plataforma o número de Steam). Copia el **enlace de descarga**
   que te da (lleva tu clave: es secreto) y ponlo: `npx wrangler secret put FEED_AWIN` (pega el enlace cuando lo pida).
3. **Admitad / Mitgo** (Green Man Gaming, Humble, GOG, Ubisoft… cuando te acepten): en el programa aceptado (*Programas → Mis
   programas → el programa*), su apartado de **feeds de productos** (*Product feeds*; el nombre del menú puede cambiar), con tu espacio
   «Playnido» y formato **XML/YML**. Copia el enlace de descarga y ponlo: `npx wrangler secret put FEED_ADMITAD`.
   Cada programa de Admitad suele dar su propio feed: los demás van en secretos con otro final, uno por feed, p. ej.
   `npx wrangler secret put FEED_ADMITAD_GMG`, `npx wrangler secret put FEED_ADMITAD_HUMBLE`, `npx wrangler secret put FEED_ADMITAD_GOG`
   (igual en Awin: `FEED_AWIN_2`…). Tiene que empezar por `FEED_AWIN` o `FEED_ADMITAD`: así sabe si es CSV o XML.
4. **Fanatical** (aparte, más al día): cuando te acepten en Awin, pide su clave de la *Affiliate Products API* a
   affiliates@fanatical.com y ponla: `npx wrangler secret put FANATICAL_KEY`.
5. **Epic Games** (no tiene programa ni feed): su precio sale de IsThereAnyDeal, con su enlace y su nombre al lado. Registra una app en
   https://isthereanydeal.com/apps/my/ y pon su clave: `npx wrangler secret put ITAD_KEY`.
6. **Instant Gaming en Reino Unido, Polonia y Portugal** (en dinero, no en saldo): en Admitad, pide la oferta **«Instant Gaming [CPS]
   UK, PL, PT»**; antes, comprueba en sus condiciones que acepta tráfico de **aplicaciones / software** (no solo webs). Cuando la
   aprueben, pega su deeplink (con `{url}` en `ulp=`) en `lib/affiliate.js`, línea de Instant Gaming, en `byRegion: { …, wrap: '' }`.
   Con eso, quien tenga Playnido en esos tres países compra con el enlace de Admitad; el resto, con tu `igr`.

El precio de **Instant Gaming** no viene de ningún feed (no tiene): la app lo pide al servicio de su extensión oficial, desde el PC de
cada uno y solo al abrir un juego (`lib/keyprices.js`). Para apagarlo en todas las apps al momento (si Instant lo pidiera):
`npx wrangler secret put IG_EXT_OFF` con `1`; para volver a encenderlo, `npx wrangler secret delete IG_EXT_OFF`.

Para ver si un feed va bien: `npx wrangler d1 execute playnido --remote --command "SELECT feed, v FROM feed_state"` (por dónde va, cuántos
productos ha leído -`n`- y cuántos ha guardado -`ok`-; `err` si la red no lo da). Sin ningún feed ni clave puestos, la app enseña las
webs de claves como enlace («Ver precio»), como hasta ahora.

Loaded (antes CDKeys) es un revendedor de claves: sus precios no salen aunque su feed esté puesto (decisión: «solo ponemos llaves
oficiales»).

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
- **Instant Gaming**: ya no se leen precios de su web (su `robots.txt` no deja leer sus búsquedas). Su panel no tiene feed ni API de
  precios. Desde el 11-12-2026 su precio sale con el servicio de su extensión oficial (ver arriba), con el código `igr`; sin precio, sale
  como enlace («Ver precio en Instant Gaming»). Si un día dan un feed, va como los demás (`FEED_AWIN_IG` o `FEED_ADMITAD_IG`); si dan
  una API, el conector `instant` del servidor (`igAdapt` en `server/worker.js`, con `IG_API_URL` e `IG_API_KEY`) está preparado.
- **IsThereAnyDeal**, desde el 11-12-2026, solo para el precio de **Epic Games**: las webs de claves salen de los feeds de afiliado.
- **Green Man Gaming, Humble…** (Mitgo): cuando acepten, mirar si dan un catálogo o feed de precios para afiliados.
