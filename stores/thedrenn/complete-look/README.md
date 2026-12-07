# Complete the Look pilot

This adds a curated cross-sell section to Drenn's standard product template,
immediately after the main product information and before the reviews section.
It is currently installed only on the unpublished **Drenn - Complete the Look pilot**
theme. The live theme is unchanged.

## Merchandising

In Shopify Admin, open a product and edit the pinned **Complete the Look**
metafield. Select up to four complementary products and save. The selected order
is the display order. Leave the field empty to hide the section on that product.
The section skips the current product and unavailable products, and never fills
unused slots with generic recommendations.

The four-card pilot product is **Skeleton Graphic Waffle Knit Sweatshirt**, paired with
**Wide Leg Multi-Pocket Loose Fit Straight Jeans**, **Striped Panel Wide Leg
Sweatpants**, **Y2K Streetwear Trainers**, and **Drenn Streetwear Outerwear |
Gothic Fleece Jacket**. The jeans and sweatpants are two styling options, not
items to wear together. The four cards appear in one row on desktop and a
two-by-two grid on mobile.

The two-card pilot is **Drenn Leopard Panel Baggy Barrel Sweatpants**, paired
with **Drenn Solid Boxy Pullover Hoodie** and **Drenn Retro Graffiti | Y2K Punk
Skate Sneakers**. Both pilots use the same unpublished theme, so they can be
compared without changing the live store.

Merchant preview links (Shopify Admin access required):

- Four cards: `https://thedrenn.co.uk/products/skeleton-graphic-waffle-knit-sweatshirt?preview_theme_id=210928271697`
- Two cards: `https://thedrenn.co.uk/products/drenn-leopard-panel-baggy-barrel-sweatpants?preview_theme_id=210928271697`

For teammates without Shopify Admin access, open **Online Store → Themes →
Drenn - Complete the Look pilot → Preview**, use the preview bar's link icon to
copy a visitor preview URL, and append each product path above to that URL.
Shopify visitor preview links expire after two days.

## VA workflow for new products

1. Before publishing a new product, open its Shopify Admin product page and
   fill the pinned **Complete the Look** metafield. Choose products that can
   actually be worn with the new item, not other versions of the same item.
2. Aim for four distinct roles where the assortment supports them. For a top,
   use two bottom options, footwear, and a layer. For a bottom, use a top,
   layer, footwear, and one additional compatible styling option. The order
   selected in Admin is the order shown on the page.
3. Check the selected products' photos, available sizes, colour, fit, season,
   and online-store publication. Check the product page preview and each size
   picker. Replace a match when it is retired or no longer available.
4. Run the audit after each product upload batch and review its CSV for empty,
   duplicate, self-referencing, or unpublished selections:

   ```sh
   node stores/thedrenn/complete-look/audit-matches.mjs --csv /tmp/drenn-look-audit.csv
   ```

The field belongs to the product, so matching does not require a code change.
It currently uses one list for every colour of that product. For multicolour
products, choose versatile matches that work with all colours; truly
colour-specific looks need a variant-aware extension before storewide rollout.
On the current live theme the field is stored in Admin but the section is not
displayed until the new theme code is published.

## Code

- `source/sections/aa-complete-the-look.liquid` renders the Shopify product
  references from `custom.complete_the_look`.
- `source/assets/aa-complete-the-look.css` controls the responsive card layout.
- Each product card uses the theme's existing quick-add component. Products
  with size choices open the theme's size picker before they can be added.
- `deploy-preview.mjs` creates or updates the unpublished theme, installs the
  metafield definition, and inserts the section between product details and
  reviews in the current theme template. It seeds both pilot selections once;
  running it again preserves merchant edits.
- `audit-matches.mjs` checks product coverage and invalid references and can
  write an actionable CSV after new products are added.

The heading, maximum card count, and section colours can be edited in the
theme editor. Product matches are managed on the product page. The section is
blank for products without selections.

To rerun the preview deployment from `ecommerce-skills`, use Node 22 or later:

```sh
node stores/thedrenn/complete-look/deploy-preview.mjs
```

The script never publishes a theme. When ready to launch, copy the section,
stylesheet, and template placement into the current main theme after reviewing
the preview and any subsequent live-theme changes.
