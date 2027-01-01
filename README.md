# N3D Catalog

Customer-facing catalog of your N3D designs with prices, plus an admin
panel for pricing, N3D sync, and pushing to Square. Light and dark mode on both.

## What it does

**Storefront (`/`)**
- Starts with a question instead of a list: what's in stock, keychains, a type, a
  region, Poké Balls, Extras or every design. Search (name, type, region,
  Pokédex #) is always at the top. Only choices you have designs for appear.
- On a tablet or computer the list and the picked design sit side by side. On a
  phone the list is one row per design, and a design opens over it; swipe or use
  the arrows for the next one, and the phone's Back button works. Every list and
  design has its own address, so a link to one can be shared.
- Each design shows its price (and Large price, if offered) and whether it's in
  stock, plus a "Buy online" button when it
  has a shop link (hidden in kiosk mode). Print time, weight, filament colors and
  the description are under "About this print". A design
  N3D hasn't sent a photo for yet shows "Photo coming soon" instead of a
  broken image (admin's Designs table shows "No photo" the same way) — sync
  again once N3D has rendered it.
- Photos, like the evolution sprites, are downloaded once after each sync and
  cached in `/app/data/photos` instead of being hotlinked from N3D on every
  visit — the storefront, admin, and a Square push all use the cached copy
  once it's there. A photo is only re-downloaded when N3D's URL for it
  changes; until the cache catches up (right after a sync, or briefly for a
  brand-new design) it falls back to N3D's URL directly.
- Browse-only: there's no cart, online ordering or payment.
- Keychains are their own category and their own products: "Pikachu Keychain" has
  its own page, price and stock, and isn't listed on the ball's page. Searching
  and the in-stock list show both. Shiny isn't shown on the storefront.
- Evolution families: the design view shows the whole family (e.g. Squirtle →
  Wartortle → Blastoise) with N3D's sprites. Only Pokémon you have a
  design for appear, and tapping one opens it. After each N3D sync the server
  caches N3D's sprites in `/app/data/sprites` (re-downloading only when N3D
  changes a sprite's revision) and looks up families on PokéAPI
  (`/app/data/evolutions.json`, one lookup per new Pokémon). Run **Full resync**
  once after updating, and occasionally afterwards to pick up redrawn sprites.
- Light/dark toggle in the header. Follows the device setting until someone
  picks one, then remembers it.

- Shortcut to admin: tap the business name or logo on the start screen five times
  quickly. Nothing on the page hints at it, and admin still asks for the password.

**Admin (`/admin`)**
- **Designs:** sync from N3D (incremental or full), set a custom price per
  design, add a "Buy online" link, hide/show designs, push single designs to Square.
  Click a column title to sort by it, and again to reverse the order.
  A design can also offer a "Large" size at its own flat price you set (leave
  it blank for "not offered") — for a bigger print than N3D's own listing,
  which takes more filament/time than N3D's numbers cover so there's no
  formula for it. It shows under the regular price in the storefront's design view and,
  independently of Shiny (a design can offer Shiny, Large, both, or neither —
  there's no combined "Large Shiny" listing), pushes to Square as its own
  "Large" item variation with `<SKU>-LARGE`.
- **Keychains:** the design's pixel sprite printed flat with a hoop, regular
  colors only (no Shiny keychain). N3D says which designs have one; the others
  aren't offered (and lose their Square "Keychain" variation on the next push).
  The picture is the design's sprite, which is what gets printed; N3D's own
  keychain previews have "KC" across them. N3D only says whether there's a
  keychain (and its colors and print time) one design at a time, so after a sync
  the app works through the catalog in the background, paced by your key's rate limit, and carries on after a restart.
  The Pricing tab shows how far it is. Each design is asked about again when it
  changes, or after 30 days. A Hobbyist key only gets 100 requests per 30 days,
  so this uses at most 60 of them and continues the next month. Until a design
  has been checked, its keychain is offered.
  Priced by the same formula as the balls, from the keychain filament (g) and
  print time set under Keychains on the Pricing tab (N3D doesn't list the
  weight). "Offer keychains" turns them off everywhere. A design's own price in
  its Keychain column wins, even if N3D has no keychain for it, and 0 there
  means that design has none. Pushes to Square as a "Keychain" item
  variation with `<SKU>-KEY`. On the storefront they're a separate
  **Keychains** category.
- **Pricing:** formula for any design without a custom price:
  `(base fee + grams × per-gram + hours × per-hour) × (1 + markup%)`, with a
  minimum and optional round-up. Ease-off: above a price you set (default $25)
  only part of the rest counts (default 50%), so very big prints don't get out
  of hand; 0 turns it off. Live preview as you type.
- **Orders:** the orders placed while the site had a cart, with fulfillment status (new/printing/ready/shipped/completed/cancelled), PDF,
  resend email, CSV export.
  A red count on the Orders tab (and in the browser tab title) shows orders
  still marked "new"; click **Turn on notifications** for an alert when one
  comes in while the admin is open. Notifications need the admin on HTTPS.
- **Square:** test connection, push everything (runs in the background with a
  progress bar). Items get name, description, photo, and price. Designs priced
  at $0 go up as variable-price items. Re-pushing updates the existing item
  instead of duplicating it and only re-uploads the photo if N3D changed it.
  Turn off "Update prices in Square when re-pushing" if you'd rather manage
  prices in Square after the first push.
  Pokémon designs also get pushed with:
  - a Square category for each type (Fire, Water, ...) and one for their
    region (Kanto, Johto, Hoenn, Sinnoh, Unova, Kalos, Alola, Galar, Paldea
    — worked out from the Pokédex number; a regional form keeps the number
    of the species it's based on, so it lands under that region, not its own);
  - a second "Shiny" item variation, priced at the design's price plus the
    "Shiny version upcharge" set on the Pricing tab;
  - the Pokédex number as the item's SKU (and `<number>-SHINY` on the Shiny
    variation);
  - the Pokédex number and weight as Square item details (custom attributes),
    in addition to appearing in the description text.

  Plain balls (Poké Ball, Great Ball, ...) go into their own "Poké Balls"
  category instead, with no Shiny variation or SKU. Categories and the two
  custom attribute definitions are created in Square the first time they're
  needed and reused after that (checked against Square's real catalog, so
  nothing is duplicated by a restart or switching between sandbox and
  production). This step is independent of the core item push: if it fails
  (for example the token isn't permitted to manage categories or custom
  attributes), the price, photo, description and SKU still update, and the
  Designs tab shows a "No categories" note with Square's reason instead of
  only logging it to the container.
- **Settings:** business name, tagline, your order email, phone, PDF fine print,
  kiosk timeout, and connection tests.
- **Inventory:** if `SPOOLMAN_URL` is set, compares the filament colors your designs
  actually use against your [Spoolman](https://github.com/Donkie/Spoolman) stock,
  matched by hex color since the two systems never name colors the same way.
  Flags colors you don't stock at all and colors below a threshold you set (grams
  and match sensitivity are both adjustable). Run it on demand with **Check stock
  now** — it's not automatic, since Spoolman weights only update as you print.
- **Logo:** upload under Settings. Optional second version for dark mode. Shown in
  the store header, admin bar, and on order PDFs (PNG/JPG only for
  the PDF). Stored on the data volume, so no rebuild is needed to change it.

- **Stockroom:** if `STOCKROOM_URL` and `INTEGRATION_KEY` are set, designs linked to
  an item in [Voxelwaves Stockroom](https://github.com/wolfej4/voxelwaves-stockroom)
  show **In stock** (or **Made to order** at 0) on their card, and the design view
  shows the count (Regular on a ball's page, Keychain on a keychain's). See *Stockroom link* below.

**Kiosk mode** for a booth tablet: open `/?kiosk=1` once on that device. Hides
outside shop links, uses bigger buttons, says "Here today" instead of "In stock",
and goes back to the start screen after the idle timeout. `/?kiosk=0` turns it off. With Stockroom linked, the kiosk refreshes its stock badges
every minute, so a sale rung up in Square shows within about a minute.

## Deploy in Portainer

1. Push this folder to a Git repo (recommended) or upload it to the Docker host.
2. Portainer → Stacks → Add stack → Repository (or Upload) with `docker-compose.yml`.
3. Add the environment variables from `.env.example`. At minimum:
   `ADMIN_PASSWORD` and `SESSION_SECRET`. `N3D_API_KEY` and `SQUARE_ACCESS_TOKEN`
   can go here too, or be left out and pasted into admin instead (see below) —
   either way, try `SQUARE_ENV=sandbox` with a sandbox token first. Email can be
   set with the `SMTP_*` values or later in the admin Settings tab.
4. Deploy, open `http://<host>:8090/admin`, log in, and click **Sync from N3D**.
5. Set your business email in Settings so you get a copy of each order.

Behind HTTPS (Nginx Proxy Manager, Traefik, Cloudflare Tunnel), set
`COOKIE_SECURE=true`.

## Deploy in Dockge (compose file only)

1. Push this folder to GitHub. The included workflow builds
   `ghcr.io/wolfej4/n3d-catalog:latest` on every push to `main` (check the Actions tab).
2. In Dockge, create a stack with the contents of `compose.dockge.yaml` and paste
   your values from `.env.example` into the `.env` box.
3. If the package is private, run `docker login ghcr.io -u wolfej4` on the host once
   (a personal access token with `read:packages` as the password), or make the
   package public under GitHub → Packages → Package settings.
4. To update later: push to GitHub, wait for the build, then click Update in Dockge.

## Stockroom link

Stockroom owns the shelf count; this app owns designs and prices. They share one
secret.

1. Pick a long random secret (`openssl rand -hex 32`) and set `INTEGRATION_KEY` to it
   in **both** stacks.
2. Here, set `STOCKROOM_URL` to how this container reaches Stockroom on the LAN
   (e.g. `http://192.168.1.20:8085`), not through Pangolin/Pocket ID. In
   Stockroom, set `CATALOG_URL` to how it reaches this app.
3. In Stockroom, open each finished print under **Items** and pick its catalog
   design and version (Regular, Shiny or Keychain; Keychain needs a Stockroom
   version that knows it).
4. **Square sales** (optional): in the Square Developer Console → your app →
   Webhooks, add a subscription for `payment.created` and `payment.updated`
   pointing at `https://<your public catalog address>/api/v1/webhooks/square`.
   Set `SQUARE_WEBHOOK_URL` to that exact URL and `SQUARE_WEBHOOK_SIGNATURE_KEY` to
   the signature key Square shows, then redeploy. The access token also needs
   `ORDERS_READ`. If the catalog sits behind an auth proxy, let
   `/api/v1/webhooks/square` through without a login (Square signs every request).

When a payment completes, each line of the order that's a pushed design takes
that many off the linked Stockroom item. Square resends events and an order can
have several payments; each line still only comes off once. If Stockroom can't
be reached, the webhook answers 500 so Square tries again later. **Inventory →
Square sales → Stockroom** in admin lists the last 25 deliveries and what
happened to each line. Refunds aren't added back automatically. A line Stockroom
turns down (for example a keychain sold before Stockroom knows keychains) is
logged there and skipped; the rest of the order still comes off.

Stockroom reads `GET /api/v1/designs` (header `X-API-Key: <INTEGRATION_KEY>`) for
the link picker and copies prices onto linked items hourly. Each design lists
the versions an item can link to in `variants` (`regular`, plus `shiny` and
`keychain` where offered), with `keychain_price_cents` alongside the others.

## Notes

- The container starts as root only long enough to make `/app/data` owned by the
  app user, then runs the app unprivileged. This repairs volumes created by
  older versions. If saving ever fails anyway (for example a read-only or NFS
  mount), the admin panel shows a red warning with the fix.

- Data (designs, prices, orders, settings) lives in `/app/data/db.json` on the
  `n3d_catalog_data` volume. Back up that volume.
- If SMTP isn't configured, orders are still saved; the Orders tab shows the email as not sent, and you can
  resend once SMTP works.
- Email settings saved in admin → Settings → Email (SMTP) replace the `SMTP_*`
  environment variables, take effect immediately, and are stored (password
  included) in `db.json`. Click **Use environment variables instead** to go back.
- The N3D API key (admin → Settings) and Square access token (admin → Square)
  work the same way: saving one there replaces `N3D_API_KEY` /
  `SQUARE_ACCESS_TOKEN`, takes effect immediately, and is stored in `db.json`,
  so it survives an image update or redeploy even on hosts that don't reliably
  keep environment variables across one (some Docker Compose managers have this
  problem). Click **Use environment variable instead** to go back to the
  environment variable. `SQUARE_ENV`/`SQUARE_ENVIRONMENT` (sandbox vs.
  production) is still only an environment variable.
- Square token scopes: `ITEMS_READ`, `ITEMS_WRITE`, and `MERCHANT_PROFILE_READ`
  (for the connection test), plus `ORDERS_READ` for the sales webhook.
- Admin logins are in memory, so a container restart logs you out. Nothing else is lost.
