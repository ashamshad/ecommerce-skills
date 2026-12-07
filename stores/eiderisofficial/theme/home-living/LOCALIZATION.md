# Home & Living localization

The live Eideris theme uses Shopify's active storefront locale for shared Home & Living PDP text. It does not branch on a language code.

## Where each string lives

| Content | Shopify translation source |
| --- | --- |
| Description, specification, shipping and returns accordions | `eideris_home_living.panels.*` in `locales/en.default.json`; translated values in each locale file or Shopify's language editor |
| Order FAQ questions and answers | `eideris_home_living.faq.*` |
| Delivery, support and checkout service cards | `eideris_home_living.service.*` |
| Section accessibility labels | `eideris_home_living.aria.*` |
| FAQ and recommendation headings configured in the product template | Shopify theme template translations |
| Product specific FAQ, highlights, specifications, care, style cards and packing copy | Translations of the corresponding `custom.*` product metafields |
| Footer navigation links | Shopify `LINK` translations for the menu items |
| Sticky cart button | The theme's `products.product.add_to_cart` and `products.product.sold_out` locale keys, passed to Essential Cart Drawer before it renders |

The accordion renders the first two `custom.home_living_details` entries as product content. The shared shipping and returns accordions follow them and use locale keys. The Sansoti importer now creates those two product entries only.

## Adding another language

1. Enable and publish the language in Shopify Markets.
2. Translate the `eideris_home_living.*` theme keys, template settings, customer service menu links, and product metafields in Translate & Adapt or Shopify's language editor.
3. Check a Home & Living product page in the new locale, including the sticky cart button on desktop and mobile. The sticky cart bridge takes its labels from the active theme locale automatically.

Product JSON metafields are independent translations per product. Adding a language exposes the content to translation, but it does not create translated product copy automatically. Run or review the translation workflow for each product before publishing the locale. For JSON values, keep field names, image URLs and item order intact while translating text values.

The live theme migration backup is in `stores/eiderisofficial/backups/home-living-modular-i18n-2026-10-15T19-55-08-918Z/`.
