#!/usr/bin/env node

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL as rawShopifyGraphQL } from '../../lib/shopify.js';
import { SELECTED_20_TAGS, SELECTED_20_SEO } from './sansoti-selected-20-merchandising.js';
import { NEXT_20_PRODUCTS } from './sansoti-next-20-drafts.js';

const APPLY = process.argv.includes('--apply');
const TEMPLATE_SUFFIX = 'home-living';
const INVENTORY_POLICY = 'CONTINUE';
const LEDGER_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'sansoti-product-imports.csv');
const MAX_IMAGES = 12;
const STYLE_QUALITY = [
  { title: 'Suits Every Interior', text: 'Timeless shapes that adapt to your space, not the other way around.', icon: 'https://cdn.shopify.com/s/files/1/0942/1032/6856/files/THOMLER_250_x_250_px_1.gif?v=1783113962' },
  { title: 'Quality, Made to Last', text: 'Tested and selected to stay beautiful for years.', icon: 'https://cdn.shopify.com/s/files/1/1060/5327/1890/files/shield_1.gif?v=1774002693' },
];
const PACKED_WITH_CARE = {
  label: 'Your order', title: 'Packed with Care',
  image: 'https://cdn.shopify.com/s/files/1/0962/8270/6249/files/eideris-packed-with-care-lifestyle.png?v=1791315382',
  image_alt: 'Woman carefully packing a cream home textile into an Eideris order box',
  items: [
    { icon: 'box', title: 'Protected packaging', text: 'Every product is carefully packed to help it arrive safely.' },
    { icon: 'clock', title: 'Track & trace', text: 'You will receive tracking details as soon as your order is on its way.' },
    { icon: 'check', title: 'Straightforward support', text: 'If something is not right, contact us and we will help resolve it.' },
  ],
};

async function shopifyGraphQL(shopDomain, accessToken, query, variables = {}) {
  let lastError;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      return await rawShopifyGraphQL(shopDomain, accessToken, query, variables);
    } catch (error) {
      lastError = error;
      if (!/fetch failed|HTTP 429|HTTP 5\d\d/i.test(error.message) || attempt === 4) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
    }
  }
  throw lastError;
}

const CATEGORY_MAP = {
  'Cushion Covers': { collections: ['home-living', 'home-textiles', 'cushion-covers'], tags: ['Home & Living', 'Home Textiles', 'Cushion Covers', 'CJ Mapping Required'], productType: 'Cushion Cover' },
  'Throws & Blankets': { collections: ['home-living', 'home-textiles', 'throws-blankets'], tags: ['Home & Living', 'Home Textiles', 'Throws & Blankets', 'CJ Mapping Required'], productType: 'Throw Blanket' },
  'Towels': { collections: ['home-living', 'bathroom', 'towels'], tags: ['Home & Living', 'Bathroom', 'Towels', 'CJ Mapping Required'], productType: 'Towel Set' },
  'Rugs': { collections: ['home-living', 'rugs'], tags: ['Home & Living', 'Rugs', 'CJ Mapping Required'], productType: 'Rug' },
  'Bath Mats': { collections: ['home-living', 'bathroom', 'bath-mats'], tags: ['Home & Living', 'Bathroom', 'Bath Mats', 'CJ Mapping Required'], productType: 'Bath Mat' },
  'Shower Curtains': { collections: ['home-living', 'bathroom', 'shower-curtains'], tags: ['Home & Living', 'Bathroom', 'Shower Curtains', 'CJ Mapping Required'], productType: 'Shower Curtain' },
  'Table Linen': { collections: ['home-living', 'kitchen-dining', 'table-linen'], tags: ['Home & Living', 'Kitchen & Dining', 'Table Linen', 'CJ Mapping Required'], productType: 'Table Linen' },
  'Tableware & Serveware': { collections: ['home-living', 'kitchen-dining', 'tableware-serveware'], tags: ['Home & Living', 'Kitchen & Dining', 'Tableware & Serveware', 'CJ Mapping Required'], productType: 'Tableware & Serveware' },
  'Drinkware & Barware': { collections: ['home-living', 'kitchen-dining', 'drinkware-barware'], tags: ['Home & Living', 'Kitchen & Dining', 'Drinkware & Barware', 'CJ Mapping Required'], productType: 'Drinkware & Barware' },
  'Cutlery': { collections: ['home-living', 'kitchen-dining', 'cutlery'], tags: ['Home & Living', 'Kitchen & Dining', 'Cutlery', 'CJ Mapping Required'], productType: 'Cutlery Set' },
  'Cookware & Food Prep': { collections: ['home-living', 'kitchen-dining', 'cookware-food-prep'], tags: ['Home & Living', 'Kitchen & Dining', 'Cookware & Food Prep', 'CJ Mapping Required'], productType: 'Cookware & Food Prep' },
  'Kitchen Storage & Organisation': { collections: ['home-living', 'kitchen-dining', 'kitchen-storage-organisation'], tags: ['Home & Living', 'Kitchen & Dining', 'Kitchen Storage & Organisation', 'CJ Mapping Required'], productType: 'Kitchen Storage & Organisation' },
  'Kitchen Mats & Textiles': { collections: ['home-living', 'kitchen-dining', 'kitchen-mats-textiles'], tags: ['Home & Living', 'Kitchen & Dining', 'Kitchen Mats & Textiles', 'CJ Mapping Required'], productType: 'Kitchen Mat' },
};

const PREVIOUS_PRODUCTS = [
  p('set-kussenslopen-katoen-linnen', 'Cotton-Linen Cushion Cover Set – 2-Piece', 'cotton-linen-cushion-cover-set', 'Cushion Covers', '70% cotton and 30% linen', 'Two 45 × 45 cm cushion covers. Cushion inserts are not included.', 'Machine wash at 30°C on a gentle cycle. Do not bleach. Reshape while damp and line dry. Iron on low heat if needed.', ['Natural cotton-linen texture', 'Two covers in every set', 'Concealed zip closure'], ['Breathable cotton-linen blend', 'Coordinated two-piece set', 'Standard 45 × 45 cm size', 'Five timeless colours'], 'Bring natural texture to a sofa or bed with a coordinated pair of cotton-linen cushion covers in calm, versatile colours.', 'The breathable woven blend and concealed zips create a relaxed, tailored finish that works across modern and classic interiors.', [['Closure', 'Concealed zip'], ['Set size', 'Two cushion covers']], 'Cotton-linen cushion cover set with two 45 × 45 cm covers in five neutral colours. Inserts are not included.'),
  p('handgebreid-chunky-plaid-chenille', 'Chunky Chenille Throw', 'chunky-chenille-throw', 'Throws & Blankets', '100% polyester chenille', 'One hand-knitted chunky chenille throw in the selected colour.', 'Hand wash cold or use a delicate machine cycle at 30°C inside a laundry bag. Do not bleach or wring. Dry flat and do not iron.', ['Chunky hand-knitted texture', 'Soft chenille yarn', 'Ten colour options'], ['Statement chunky knit', 'Soft chenille feel', 'Breathable open weave', 'Designed for sofas and beds'], 'Create an inviting focal point with a chunky chenille throw that combines tactile softness with an expressive hand-knitted look.', 'The open knit adds warmth without feeling visually heavy, making it an easy layer for a sofa, reading chair or the end of a bed.', [['Construction', 'Hand-knitted open weave'], ['Size', 'One size']], 'Soft chunky chenille throw with a hand-knitted open weave, available in ten colours for sofas, chairs and beds.'),
  p('kussenhoes-geborduurd-madeliefje-katoen-lavendel-ivoor', 'Embroidered Daisy Cushion Cover', 'embroidered-daisy-cushion-cover', 'Cushion Covers', '100% cotton', 'One embroidered cushion cover in the selected size and colour. Cushion insert is not included.', 'Machine wash at 30°C on a gentle cycle with similar colours. Turn inside out before washing, line dry and iron on low heat from the reverse.', ['Cotton with embroidered daisies', 'Two versatile sizes', 'Concealed zip closure'], ['Detailed floral embroidery', 'Soft breathable cotton', 'Square and lumbar sizes', 'Five fresh colourways'], 'Add a crafted floral accent to a sofa, chair or bed with a cotton cushion cover finished with embroidered daisies.', 'Choose the square or lumbar format and layer it with plain cushions to bring pattern and colour into the room without overwhelming the space.', [['Closure', 'Concealed zip'], ['Insert', 'Not included']], 'Cotton cushion cover with embroidered daisies, available in square and lumbar sizes across five fresh colourways.'),
  p('luxe-geweven-tafelloper-zigzag', 'Zigzag Woven Table Runner', 'zigzag-woven-table-runner', 'Table Linen', '100% polyester microfibre', 'One woven table runner in the selected colour and length.', 'Machine wash at 30°C on a gentle cycle. Do not bleach. Line dry and iron on low heat from the reverse.', ['Textured zigzag weave', 'Eight useful lengths', 'Finished with soft fringe'], ['Refined woven texture', 'Three neutral colours', 'Eight table-friendly lengths', 'Protects against light scratches'], 'Give a dining table, console or sideboard a softer finish with a woven runner featuring a restrained zigzag pattern and fringed edges.', 'Three muted colours and eight lengths make it easy to create a balanced centre layer for everyday dining or a more considered table setting.', [['Construction', 'Woven zigzag pattern'], ['Finish', 'Fringed ends']], 'Textured zigzag table runner in three neutral colours and eight lengths, finished with soft decorative fringe.'),
  p('omkeerbare-katoenen-plaid-bloemenpatroon', 'Reversible Marigold Cotton Throw', 'reversible-marigold-cotton-throw', 'Throws & Blankets', '100% cotton gauze', 'One reversible cotton throw in the selected size.', 'Machine wash at 30°C on a gentle cycle with similar colours. Do not bleach. Line dry or tumble dry on low. Iron on low heat if needed.', ['Reversible two-colour design', 'Breathable cotton gauze', 'Three generous sizes'], ['Two looks in one throw', 'Soft 100% cotton gauze', 'Vintage floral pattern', 'Three versatile sizes'], 'Refresh a sofa or bed with a reversible cotton throw that pairs warm marigold orange with a calming turquoise floral design.', 'The breathable gauze weave feels soft and light, while the two-sided pattern lets you change the mood of the room with a simple turn.', [['Design', 'Reversible floral pattern'], ['Colours', 'Marigold orange and turquoise']], 'Reversible 100% cotton gauze throw with a vintage floral pattern, available in three generous sizes.'),
  p('badhanddoeken-set-8', 'Quick-Dry Towel Set – 8-Piece', 'quick-dry-towel-set-8-piece', 'Towels', '100% polyester coral fleece, 280 g/m²', 'Eight matching 70 × 140 cm towels in the selected colour.', 'Machine wash at 40°C with similar colours before first use. Do not bleach or use fabric softener. Tumble dry on low or line dry.', ['Eight towels in every set', 'Quick-drying coral fleece', 'Lightweight 280 g/m² fabric'], ['Complete eight-piece set', 'Soft coral-fleece surface', 'Fast moisture release', 'Suitable for home, gym or travel'], 'Keep a generous supply of soft, quick-drying towels ready with an eight-piece set designed for bathrooms, exercise and travel.', 'The lightweight coral fleece absorbs moisture without the bulk of a heavy towel, then dries quickly between uses.', [['Dimensions', '70 × 140 cm per towel'], ['Fabric weight', '280 g/m²']], 'Eight-piece quick-dry towel set in soft 280 g/m² coral fleece, suitable for bathrooms, sport and travel.'),
  p('vloerkleed-organische-vorm-antislip', 'Organic Shape Rug', 'organic-shape-rug', 'Rugs', '100% polyester with a non-slip backing', 'One 80 × 120 cm organic-shape rug in the selected design.', 'Vacuum regularly using low suction. Blot spills immediately with a clean damp cloth. Hand wash cold when needed and air dry flat.', ['Sculptural organic outline', 'Soft dense polyester pile', 'Non-slip backing'], ['Modern organic silhouette', 'Soft underfoot texture', 'Stable non-slip base', 'Five abstract designs'], 'Introduce movement and softness to a room with an organic-shape rug designed as a compact statement piece.', 'Its irregular outline breaks up straight architectural lines, while the dense polyester surface adds comfort beside a bed, chair or console.', [['Dimensions', '80 × 120 cm'], ['Backing', 'Non-slip']], 'Modern 80 × 120 cm organic-shape rug with a soft polyester pile, non-slip backing and five abstract designs.'),
  p('mousseline-deken-katoen-licht-ademend', 'Cotton Muslin Throw', 'cotton-muslin-throw', 'Throws & Blankets', '100% cotton muslin', 'One cotton muslin throw in the selected colour and size.', 'Machine wash at 30°C on a gentle cycle with similar colours. Do not bleach. Tumble dry on low or line dry. The muslin becomes softer with washing.', ['Breathable cotton muslin', 'Three generous sizes', 'Light four-season layer'], ['Soft 100% cotton', 'Airy gauze construction', 'Three useful sizes', 'Naturally crinkled finish'], 'Layer a sofa or bed without adding unnecessary weight with an airy cotton muslin throw made for year-round comfort.', 'The open gauze construction circulates air and becomes softer with washing, making it especially comfortable for warm sleepers and relaxed lounging.', [['Construction', 'Breathable muslin gauze'], ['Finish', 'Naturally crinkled']], 'Lightweight 100% cotton muslin throw in three sizes, with a breathable gauze weave that softens over time.'),
  p('kussenhoezen-nepbont-zacht-luxe', 'Faux Fur Cushion Cover', 'faux-fur-cushion-cover', 'Cushion Covers', '100% polyester faux fur', 'One 43 × 43 cm faux-fur cushion cover. Cushion insert is not included.', 'Machine wash cold on a delicate cycle. Do not bleach or iron. Air dry flat and gently brush the pile once dry.', ['Soft faux-fur front', 'Standard 43 × 43 cm size', 'Concealed zip closure'], ['Plush tactile surface', 'Smooth coordinating reverse', 'Five versatile colours', 'Cover only – insert not included'], 'Bring an extra-soft accent to a sofa, armchair or bed with a faux-fur cushion cover in a versatile square format.', 'The plush front adds depth and warmth, while the smooth reverse and concealed zip keep the cover neat and easy to style.', [['Dimensions', '43 × 43 cm'], ['Closure', 'Concealed zip']], 'Soft 43 × 43 cm faux-fur cushion cover with a concealed zip and five colours. Cushion insert is not included.', { excludeValues: ['5 Pack Bundle (Save More)'] }),
  p('kussenslopen-katoen-linnen-franjes', 'Fringed Cotton-Linen Cushion Cover', 'fringed-cotton-linen-cushion-cover', 'Cushion Covers', '70% cotton and 30% linen', 'One fringed cushion cover in the selected size and colour. Cushion insert is not included.', 'Machine wash at 30°C on a gentle cycle. Do not bleach. Reshape the fringe while damp, line dry and iron on low heat if needed.', ['Natural cotton-linen blend', 'Square and lumbar sizes', 'Decorative fringed edge'], ['Soft woven texture', 'Fringe on every edge', 'Two versatile sizes', 'Five calm colours'], 'Add a relaxed finishing layer to a sofa or bed with a cotton-linen cushion cover framed by soft decorative fringe.', 'The natural woven texture and restrained colours create an easy Scandinavian look, with square and lumbar formats for balanced arrangements.', [['Closure', 'Concealed zip'], ['Insert', 'Not included']], 'Fringed cotton-linen cushion cover in square and lumbar sizes, available in five calm colours. Insert not included.'),
  p('gazen-katoenen-plaid-jacquard-kwasten', 'Jacquard Cotton Gauze Throw', 'jacquard-cotton-gauze-throw', 'Throws & Blankets', '100% cotton gauze', 'One jacquard cotton gauze throw in the selected colour and size.', 'Machine wash at 30°C on a gentle cycle. Do not bleach. Line dry or tumble dry on low. Gently reshape the tassels while damp.', ['Layered cotton gauze', 'Woven jacquard pattern', 'Finished with tassels'], ['Soft 100% cotton', 'Dimensional layered weave', 'Two reversible colourways', 'Queen and King sizes'], 'Add a soft patterned layer to a bed or sofa with a multi-layer cotton gauze throw finished with a woven jacquard motif and tassels.', 'The airy construction balances warmth with breathability, while the generous dimensions give the throw enough presence for larger beds and sofas.', [['Construction', 'Multi-layer jacquard gauze'], ['Finish', 'Tasselled edges']], 'Multi-layer 100% cotton gauze throw with a jacquard pattern and tassels, available in two generous sizes.', { valueMap: { Queen: '200 × 230 cm', King: '230 × 250 cm' } }),
  p('vloerkleed-polypropyleen-hal-woonkamer', 'Washable Polypropylene Rug', 'washable-polypropylene-rug', 'Rugs', '100% polypropylene', 'One washable rug in the selected size.', 'Machine wash at 30°C on a gentle cycle. Do not bleach or tumble dry. Reshape while damp and air dry flat.', ['Durable polypropylene weave', 'Three compact sizes', 'Machine washable'], ['Easy-care woven surface', 'Three practical sizes', 'Neutral charcoal finish', 'Suitable for busy spaces'], 'Add softness to a hallway, bedroom or compact living space with a durable woven rug in a versatile charcoal tone.', 'Three manageable sizes make it easy to position beside a bed, beneath a console or inside an entrance, while the washable construction supports everyday use.', [['Colours', 'Charcoal'], ['Care', 'Machine washable at 30°C']], 'Washable polypropylene rug in three compact sizes, designed for hallways, bedrooms and busy living spaces.', { optionNameMap: { 'Aantal haken': 'Size' } }),
  p('vintage-vloerkleed-korte-pool-antislip', 'Vintage Washable Rug', 'vintage-washable-rug', 'Rugs', '100% polyester with a non-slip rubber backing', 'One vintage-pattern rug in the selected colour and size.', 'Machine wash cold on a gentle cycle. Do not bleach or tumble dry. Air dry flat and vacuum regularly using low suction.', ['Soft short-pile surface', 'Machine-washable design', 'Non-slip rubber backing'], ['Vintage-inspired pattern', 'Low-maintenance short pile', 'Stable non-slip backing', 'Three colour and size combinations'], 'Introduce a softly aged pattern to a hallway, bedroom or kitchen with a washable short-pile rug designed for practical everyday use.', 'The low profile is easy to maintain and the rubber backing helps keep the rug stable, making it a useful decorative layer for busy spaces.', [['Pile', 'Short pile'], ['Backing', 'Non-slip rubber']], 'Washable vintage-style short-pile rug with a non-slip rubber backing, available in three colour and size combinations.', { optionNameMap: { Thema: 'Colour & Size' } }),
  p('gevlochten-rond-jutetapijt-natuurvezel', 'Round Braided Jute Rug', 'round-braided-jute-rug', 'Rugs', '100% natural jute', 'One round braided jute rug in the selected colour and diameter.', 'Vacuum regularly without a rotating brush. Blot spills immediately with a barely damp cloth. Do not soak or machine wash. Air dry flat.', ['Natural braided jute', 'Four round sizes', 'Reversible construction'], ['Renewable natural fibre', 'Hand-braided texture', 'Reversible design', 'Four useful diameters'], 'Bring warmth and an organic shape to a room with a round rug braided from natural jute fibres.', 'The reversible construction and four compact diameters make it a flexible layer for entrances, bedrooms, reading corners and smaller seating areas.', [['Shape', 'Round'], ['Construction', 'Braided and reversible']], 'Round braided rug made from natural jute, available in four diameters and two understated colourways.'),
  p('badmat-microvezel-dik-grijs', 'Thick Microfibre Bath Mat', 'thick-microfibre-bath-mat', 'Bath Mats', '100% polyester microfibre with a non-slip TPR backing', 'One thick microfibre bath mat in the selected colour and size.', 'Machine wash cold on a gentle cycle with mild detergent. Do not bleach or use fabric softener. Air dry flat before placing it on a clean, dry floor.', ['Extra-thick microfibre pile', 'Absorbent and soft underfoot', 'Non-slip TPR backing'], ['Cushioned thick pile', 'Fast moisture absorption', 'Three bathroom-friendly sizes', 'Four neutral colours'], 'Step onto a soft, absorbent surface after a bath or shower with a thick microfibre mat designed for everyday bathroom comfort.', 'The dense pile absorbs splashes and feels warm underfoot, while the non-slip backing helps the mat stay stable on a clean, dry floor.', [['Backing', 'Non-slip TPR'], ['Sizes', '40 × 60, 50 × 80 and 60 × 90 cm']], 'Thick absorbent microfibre bath mat with a non-slip backing, available in three sizes and four neutral colours.'),
  p('badmat-wafelstructuur-beige', 'Waffle Bath Mat', 'waffle-bath-mat', 'Bath Mats', '100% polyester microfibre with a non-slip backing', 'One waffle-texture bath mat in the selected colour and size.', 'Machine wash at 30°C on a gentle cycle. Do not bleach or tumble dry. Air dry flat before placing it back on a clean, dry floor.', ['Absorbent waffle texture', 'Three practical sizes', 'Non-slip backing'], ['Spa-inspired waffle surface', 'Quick-drying microfibre', 'Three useful lengths', 'Beige and Grey colourways'], 'Create a calm spa-like finish with a waffle-texture bath mat that absorbs splashes and feels soft underfoot.', 'Three sizes include a longer runner format, making the mat suitable beside a shower, bath, double vanity or across a wider tiled area.', [['Backing', 'Non-slip'], ['Sizes', '46 × 77, 61 × 92 and 61 × 183 cm']], 'Absorbent waffle-texture bath mat with a non-slip backing, available in three sizes and two neutral colours.'),
  p('badmat-microvezel-antislip', 'Quick-Dry Microfibre Bath Mat', 'quick-dry-microfibre-bath-mat', 'Bath Mats', '100% polyester microfibre with a non-slip TPR backing', 'One quick-dry microfibre bath mat in the selected colour and size.', 'Machine wash cold on a gentle cycle. Do not bleach or use fabric softener. Air dry flat before placing it on a clean, dry floor.', ['Soft absorbent microfibre', 'Quick-drying surface', 'Non-slip TPR backing'], ['Fast moisture absorption', 'Warm soft pile', 'Two practical sizes', 'Six colour options'], 'Keep the bathroom floor feeling drier with a soft microfibre mat designed to absorb moisture and release it quickly.', 'The plush surface feels warm on bare feet and the non-slip backing supports stable placement beside a bath, shower or sink.', [['Backing', 'Non-slip TPR'], ['Sizes', '40 × 60 and 50 × 80 cm']], 'Soft quick-dry microfibre bath mat with a non-slip backing, available in two sizes and six colours.'),
  p('tafellaken-katoen-linnen-strepen-kwastrand', 'Striped Cotton-Linen Tablecloth', 'striped-cotton-linen-tablecloth', 'Table Linen', '70% cotton and 30% linen', 'One striped tablecloth in the selected pattern and size.', 'Machine wash at 30°C on a gentle cycle with similar colours. Do not bleach. Line dry and iron on low to medium heat while slightly damp.', ['Natural cotton-linen blend', 'Seven striped patterns', 'Finished with tasseled edges'], ['Soft woven texture', 'Seven understated patterns', 'Square and rectangular sizes', 'Decorative tasselled edge'], 'Set a relaxed table with a cotton-linen cloth combining understated stripes, a soft woven texture and tasselled edges.', 'Seven pattern choices and three sizes make it suitable for breakfast tables, everyday dining and larger gatherings without feeling overly formal.', [['Construction', 'Woven striped design'], ['Finish', 'Tasselled edges']], 'Striped cotton-linen tablecloth with tasselled edges, available in seven patterns and three table-friendly sizes.'),
  p('jacquard-tafelloper-vogel-bloem', 'Bird & Floral Jacquard Table Runner', 'bird-floral-jacquard-table-runner', 'Table Linen', '100% polyester microfibre', 'One jacquard table runner in the selected length.', 'Machine wash at 30°C on a gentle cycle. Do not bleach. Line dry and iron on low heat from the reverse.', ['Woven bird and floral motif', 'Seven table-friendly lengths', 'Finished with tassels'], ['Detailed jacquard pattern', 'Soft durable microfibre', 'Seven useful lengths', 'Decorative tasselled ends'], 'Bring a crafted country-inspired accent to a dining table, console or sideboard with a jacquard runner woven with birds and flowers.', 'The detailed pattern creates depth without the fragility of surface printing, while seven lengths make it easy to fit different tables and furniture.', [['Construction', 'Jacquard woven'], ['Finish', 'Tasselled ends']], 'Jacquard table runner with a woven bird and floral motif, available in seven lengths and finished with tassels.'),
  p('chenille-plaid-visgraat-kwasten', 'Chenille Herringbone Throw', 'chenille-herringbone-throw', 'Throws & Blankets', '100% polyester chenille', 'One 180 × 130 cm chenille throw in the selected colour.', 'Machine wash at 30°C on a gentle cycle with similar colours. Do not bleach. Line dry or tumble dry on low. Reshape the tassels while damp.', ['Soft chenille yarn', 'Classic herringbone weave', 'Finished with tassels'], ['Soft tactile chenille', 'Timeless herringbone pattern', 'Generous 180 × 130 cm size', 'Four understated colours'], 'Layer a sofa, chair or bed with a soft chenille throw featuring a classic herringbone weave and relaxed tasselled edges.', 'The 180 × 130 cm format is generous enough for lounging while remaining easy to fold and style as a decorative layer.', [['Dimensions', '180 × 130 cm'], ['Finish', 'Tasselled edges']], 'Soft 180 × 130 cm chenille throw with a herringbone weave, tasselled edges and four understated colours.'),
];

const PREVIOUS_BATCH_PRODUCTS = [
  p('teddy-fleece-plaid-bank-bed', 'Teddy Fleece Throw', 'teddy-fleece-throw', 'Throws & Blankets', '100% polyester teddy fleece', 'One reversible teddy-fleece throw in the selected colour and size.', 'Machine wash at 30°C on a gentle cycle with similar colours. Do not bleach or iron. Tumble dry on low or air dry, then gently shake out the pile.', ['Teddy fleece on both sides', 'Five practical sizes', 'Four easy-to-style colours'], ['Double-sided teddy texture', 'Soft lightweight warmth', 'Five sofa and bed sizes', 'Machine-washable polyester'], 'Create a warm, inviting layer for colder evenings with a teddy-fleece throw that feels plush on both sides.', 'The fluffy double-sided surface adds softness without a rigid or heavy feel, while five sizes make it suitable for armchairs, sofas and beds.', [['Construction', 'Double-sided teddy fleece'], ['Finish', 'Bound edges']], 'Double-sided teddy-fleece throw in four versatile colours and five sizes for sofas, armchairs and beds.'),
  p('sherpa-plaid-geembosseerd-bloemmotief-warm', 'Embossed Floral Sherpa Throw', 'embossed-floral-sherpa-throw', 'Throws & Blankets', '100% polyester sherpa fleece', 'One double-layer sherpa throw in the selected colour and size.', 'Machine wash cold on a gentle cycle. Do not bleach or iron. Tumble dry on low or air dry and gently shake the fabric to restore its loft.', ['Raised floral texture', 'Double-layer sherpa fleece', 'Three generous sizes'], ['Dimensional floral surface', 'Plush double-layer warmth', 'Five considered colours', 'Machine-washable design'], 'Bring depth and warmth to a sofa or bed with a double-layer sherpa throw finished with an embossed floral pattern.', 'The raised motif catches the light and gives the soft fleece a more considered decorative finish, while three sizes cover everyday lounging and larger beds.', [['Construction', 'Double-layer fleece'], ['Pattern', 'Embossed floral']], 'Plush double-layer sherpa throw with an embossed floral texture, five colours and three versatile sizes.'),
  p('boucle-winterdeken-fleece-wol-luxe', 'Bouclé-Texture Winter Throw', 'boucle-texture-winter-throw', 'Throws & Blankets', '100% polyester bouclé fleece', 'One bouclé-texture throw in the selected colour and size.', 'Machine wash cold on a gentle cycle. Do not bleach, wring or iron. Air dry flat or tumble dry on low to protect the looped texture.', ['Soft bouclé-effect texture', 'Four neutral colours', 'Four sofa and bed sizes'], ['Tactile looped surface', 'Warm fleece construction', 'Calm Eideris colour palette', 'Easy-care polyester'], 'Add a tactile winter layer with a bouclé-effect throw designed to make sofas and beds feel softer and more inviting.', 'The looped fleece surface creates the visual depth of bouclé in an easy-care fabric, with four neutral shades selected for relaxed interiors.', [['Texture', 'Bouclé-effect fleece'], ['Season', 'Autumn and winter']], 'Bouclé-effect winter throw in four neutral colours and four sizes, made from soft easy-care polyester fleece.'),
  p('geruit-plaid-pied-de-poule-acrylwol', 'Houndstooth Fringed Throw', 'houndstooth-fringed-throw', 'Throws & Blankets', '100% acrylic knit', 'One houndstooth throw in the selected size.', 'Machine wash at 30°C on a gentle cycle. Do not bleach or tumble dry. Reshape while damp, arrange the fringe and dry flat.', ['Classic houndstooth pattern', 'Soft acrylic knit', 'Four useful sizes'], ['Graphic black-and-white design', 'Soft knitted construction', 'Decorative fringed ends', 'Four narrow and full sizes'], 'Introduce a graphic but timeless layer with a black-and-white houndstooth throw finished with soft fringed ends.', 'Four proportions include narrow styling pieces and fuller sofa sizes, making it easy to use across chairs, benches, sofas and beds.', [['Pattern', 'Black-and-white houndstooth'], ['Finish', 'Fringed ends']], 'Black-and-white houndstooth throw in four sizes, knitted from soft acrylic and finished with fringe.'),
  p('omkeerbare-bohemien-plaid-herfstbladeren', 'Reversible Autumn Leaf Throw', 'reversible-autumn-leaf-throw', 'Throws & Blankets', '100% cotton gauze', 'One reversible cotton-gauze throw in the selected colour and size.', 'Machine wash at 30°C on a gentle cycle with similar colours. Do not bleach. Tumble dry on low or line dry and reshape the tassels while damp.', ['Reversible leaf design', 'Breathable cotton gauze', 'Finished with tassels'], ['Two-sided botanical pattern', 'Soft airy cotton', 'Three seasonal colourways', 'Two generous sizes'], 'Bring a nature-inspired accent to a sofa or bed with a reversible cotton throw woven with an autumn-leaf motif.', 'The gauze construction keeps the layer breathable, while the reversible pattern and tasselled edges give it enough detail to work as a decorative bedspread or lounging throw.', [['Design', 'Reversible leaf motif'], ['Finish', 'Tasselled edges']], 'Reversible cotton-gauze throw with an autumn-leaf design, tasselled edges and two generous sizes.'),
  p('grof-gebreide-plaid-franjes', 'Chunky Knit Fringed Throw', 'chunky-knit-fringed-throw', 'Throws & Blankets', '100% acrylic', 'One chunky knitted throw in the selected colour and size.', 'Machine wash at 30°C on a delicate cycle inside a laundry bag. Do not bleach, wring or tumble dry. Reshape and dry flat.', ['Chunky knitted texture', 'Decorative fringed edge', 'Two generous sizes'], ['Tactile open knit', 'Six selected colours', 'Soft shape-retaining acrylic', 'Two sofa and bed sizes'], 'Create a relaxed focal point with a chunky knitted throw that combines a substantial weave with loose decorative fringe.', 'The edited colour range concentrates on natural, grey and green tones, while both original sizes remain available for sofas and beds.', [['Construction', 'Chunky knitted weave'], ['Finish', 'Fringed ends']], 'Chunky acrylic knitted throw with fringe, available in six selected colours and both original sizes.', { allowedValues: { Kleur: ['Naturel', 'Beige', 'Wit', 'Lichtgrijs', 'Rookgrijs', 'Groen'] } }),
  p('draagbare-sherpa-deken-mouwen', 'Wearable Sherpa Blanket', 'wearable-sherpa-blanket', 'Throws & Blankets', '100% polyester fleece with sherpa lining', 'One wearable blanket with sleeves and an integrated foot pocket in the selected colour.', 'Machine wash cold on a gentle cycle. Fasten any closures before washing. Do not bleach or iron. Tumble dry on low or air dry completely.', ['Full-length sleeves', 'Integrated foot pocket', 'Soft sherpa lining'], ['Hands-free wearable design', 'Warm enclosed foot pocket', 'Four familiar colours', 'One relaxed adult size'], 'Stay comfortably covered while reading, working or watching television with a wearable sherpa blanket designed for hands-free warmth.', 'Full-length sleeves allow easy movement and the integrated foot pocket keeps the lower body covered without the blanket slipping away.', [['Fit', 'Relaxed adult one size'], ['Design', 'Sleeves and foot pocket']], 'Wearable sherpa-lined blanket with sleeves and an integrated foot pocket, available in four colours.'),
  p('verzwaringsdeken-biologisch-katoen', 'Cotton Weighted Blanket', 'cotton-weighted-blanket', 'Throws & Blankets', 'Cotton outer with evenly distributed glass-bead filling', 'One weighted blanket in the selected colour and size.', 'Machine wash cold on a gentle cycle in a machine rated for the blanket weight. Do not bleach or tumble dry. Dry flat and ensure the blanket is fully dry before use.', ['Breathable cotton outer', 'Evenly distributed weight', 'Two compact sizes'], ['Quilted weight distribution', 'Soft cotton surface', 'Five versatile colours', '1.5 kg and 2.6 kg options'], 'Add a reassuringly substantial layer to a bed or sofa with a cotton weighted blanket designed to distribute weight evenly.', 'Quilted compartments keep the glass-bead filling spread across the blanket, while two compact sizes provide either a lap-sized or longer personal layer.', [['Weights', '1.5 kg and 2.6 kg'], ['Construction', 'Quilted weighted compartments']], 'Cotton weighted blanket with evenly distributed glass-bead filling, available in five colours and two sizes.'),
  p('jacquard-fleece-plaid-geweven', 'Geometric Jacquard Fleece Throw', 'geometric-jacquard-fleece-throw', 'Throws & Blankets', '100% polyester microfibre fleece', 'One jacquard fleece throw in the selected colour and size.', 'Machine wash at 30°C on a gentle cycle. Do not bleach or iron. Tumble dry on low or air dry and fold once completely dry.', ['Woven geometric pattern', 'Soft microfibre fleece', 'Two generous sizes'], ['Dimensional jacquard surface', 'Eight coordinated colours', 'Lightweight warmth', 'Easy-care construction'], 'Add pattern without visual clutter with a soft fleece throw featuring a restrained geometric jacquard design.', 'The woven surface gives the blanket more depth than a flat print, while two generous sizes work as both lounging throws and decorative bed layers.', [['Construction', 'Jacquard woven fleece'], ['Pattern', 'Geometric']], 'Soft geometric jacquard fleece throw in eight colours and two generous sizes for sofas and beds.'),
  p('pluche-plaid-hertenpatroon-dubbelzijdig', 'Reversible Deer Winter Throw', 'reversible-deer-winter-throw', 'Throws & Blankets', '100% polyester plush fleece', 'One reversible deer-pattern throw in the selected colour and size.', 'Machine wash cold on a gentle cycle with similar colours. Do not bleach or iron. Tumble dry on low or air dry and shake gently before use.', ['Reversible winter design', 'Soft plush fleece', 'Four sizes'], ['Seasonal deer motif', 'Two neutral colourways', 'Double-sided finish', 'Four sofa and bed sizes'], 'Bring a subtle winter motif into the room with a reversible plush throw featuring a softly patterned deer design.', 'Neutral beige and grey options keep the seasonal pattern easy to style beyond Christmas, while four sizes cover armchairs through larger beds.', [['Design', 'Reversible deer pattern'], ['Colours', 'Natural and Grey']], 'Reversible plush deer-pattern winter throw in two neutral colours and four sizes.'),
  p('kerstmotieven-kussenhoezen-set-4', 'Festive Cushion Cover Set – 4-Piece', 'festive-cushion-cover-set-4-piece', 'Cushion Covers', '100% polyester', 'Four coordinated 45 × 45 cm festive cushion covers. Cushion inserts are not included.', 'Machine wash cold on a gentle cycle. Turn the covers inside out before washing. Do not bleach or iron directly over the textured designs. Air dry flat.', ['Four covers in every set', 'Coordinated festive motifs', 'Standard 45 × 45 cm size'], ['Complete four-piece set', 'Textured Christmas designs', 'Easy sofa transformation', 'Reusable seasonal décor'], 'Prepare a sofa or bed for the festive season with four coordinated cushion covers featuring classic winter and Christmas motifs.', 'The complete set creates an immediate, balanced arrangement without mixing separate designs, while the standard size works with widely available cushion inserts.', [['Set size', 'Four cushion covers'], ['Insert', 'Not included']], 'Four-piece festive cushion-cover set in a standard 45 × 45 cm size. Cushion inserts are not included.'),
  p('corduroy-kussenhoezen-set-van-2-zacht-luxe-sansoti', 'Corduroy Cushion Cover Set – 2-Piece', 'corduroy-cushion-cover-set-2-piece', 'Cushion Covers', '100% polyester corduroy', 'Two matching corduroy cushion covers in the selected colour and size. Cushion inserts are not included.', 'Machine wash at 30°C on a gentle cycle with similar colours. Turn inside out before washing. Do not bleach. Air dry and brush the ribs lightly in one direction.', ['Two covers in every set', 'Soft ribbed corduroy', 'Two square sizes'], ['Coordinated two-piece set', 'Tactile ribbed surface', 'Four versatile colours', 'Concealed zip closure'], 'Add warm linear texture to a sofa or bed with a matching pair of soft corduroy cushion covers.', 'The pronounced ribs create depth in neutral arrangements, while two square sizes and four familiar colours make the pair easy to combine with existing cushions.', [['Set size', 'Two cushion covers'], ['Insert', 'Not included']], 'Two-piece ribbed corduroy cushion-cover set in four colours and two square sizes. Inserts are not included.'),
  p('pluche-kussenhoes-konijnenbont', 'Plush Faux-Fur Cushion Cover', 'plush-faux-fur-cushion-cover', 'Cushion Covers', '100% polyester faux fur', 'One faux-fur cushion cover in the selected colour and size. Cushion insert is not included.', 'Machine wash cold on a delicate cycle. Do not bleach or iron. Air dry flat, then gently brush the pile to restore its softness.', ['Plush faux-fur texture', 'Two square sizes', 'Three neutral colours'], ['Soft rabbit-fur look', 'Warm tactile finish', 'Concealed zip closure', 'Insert not included'], 'Introduce an extra-soft accent with a faux-fur cushion cover in a calm neutral palette.', 'The dense plush surface pairs naturally with knitted throws and smooth cotton cushions, adding warmth and contrast without relying on a bold pattern.', [['Closure', 'Concealed zip'], ['Insert', 'Not included']], 'Plush faux-fur cushion cover in three neutral colours and two square sizes. Cushion insert is not included.'),
  p('kussenhoes-45x45-katoen', 'Embroidered Floral Cotton Cushion Cover', 'embroidered-floral-cotton-cushion-cover', 'Cushion Covers', 'Cotton canvas with polyester embroidery', 'One 45 × 45 cm embroidered cushion cover in the selected pattern. Cushion insert is not included.', 'Machine wash at 30°C on a gentle cycle inside out. Do not bleach. Line dry and iron on low heat from the reverse, avoiding direct pressure on the embroidery.', ['Raised floral embroidery', 'Six selected botanical designs', 'Standard 45 × 45 cm size'], ['Detailed embroidered surface', 'Edited seasonal pattern range', 'Structured cotton canvas', 'Concealed zip closure'], 'Bring a crafted botanical accent to a sofa or bed with a cotton-canvas cushion cover finished with raised floral embroidery.', 'Six selected patterns balance warm ochre, muted green, cream and deeper floral tones, each presented with a clear customer-facing name.', [['Dimensions', '45 × 45 cm'], ['Insert', 'Not included']], 'Embroidered floral cotton-canvas cushion cover in six selected botanical patterns. Insert is not included.', { allowedValues: { Kleur: ['1', '5', '12', '18', '20', '23'] }, dropOptionNames: ['Specificatie'], valueMap: { '1': 'Midnight Floral', '5': 'Teal Mosaic', '12': 'Ochre Meadow', '18': 'Warm Botanical', '20': 'Muted Garden', '23': 'Ivory Daisy' } }),
  p('kussenhoes-3d-textuur-roze', '3D Textured Cushion Cover', '3d-textured-cushion-cover', 'Cushion Covers', 'Cotton-polyester blend', 'One textured cushion cover in the selected colour and size. Cushion insert is not included.', 'Machine wash at 30°C on a gentle cycle inside out. Do not bleach or tumble dry. Reshape while damp and air dry flat.', ['Raised three-dimensional texture', 'Six selected colours', 'Three cushion sizes'], ['Tactile woven surface', 'Square and lumbar formats', 'Edited neutral colour range', 'Removable zipped cover'], 'Add depth to a cushion arrangement with a woven cover featuring a pronounced three-dimensional surface.', 'The range is reduced to six practical neutrals and greens while retaining all three original sizes, including a lumbar format for layered styling.', [['Closure', 'Zip'], ['Insert', 'Not included']], 'Three-dimensional textured cushion cover in six selected colours and all three original sizes.', { allowedValues: { Kleur: ['Crème', 'Wit', 'Khaki', 'Grijs', 'Zwart', 'Groen'] } }),
  p('japandi-vloerkleed-hoogpolig-geometrisch-franjes-creme-woonkamer', 'Japandi Geometric Shag Rug', 'japandi-geometric-shag-rug', 'Rugs', '100% polypropylene', 'One cream geometric shag rug in the selected size.', 'Vacuum regularly using low suction without a rotating brush. Blot spills immediately with a clean damp cloth. Professional cleaning is recommended for a full wash.', ['Soft high-pile surface', 'Subtle geometric pattern', 'Eight room sizes'], ['Warm cream palette', 'Japandi-inspired design', 'Decorative fringed ends', 'Eight original sizes'], 'Anchor a living room or bedroom with a cream high-pile rug combining soft texture, a restrained geometric pattern and relaxed fringe.', 'The neutral palette works with wood, linen and natural accessories, while eight sizes cover compact reading corners through larger seating areas.', [['Pile', 'High pile'], ['Finish', 'Fringed ends']], 'Cream Japandi-inspired high-pile polypropylene rug with a geometric pattern, fringe and eight sizes.'),
  p('vloerkleed-schapenvacht-imitatie-pluizig-antislip-slaapkamer-woonkamer', 'Faux Sheepskin Rug', 'faux-sheepskin-rug', 'Rugs', '100% polyester faux fur with a non-slip backing', 'One faux-sheepskin rug in the selected colour and size.', 'Shake out and vacuum gently using low suction. Spot clean with mild detergent and cold water. Do not bleach or iron. Air dry flat and brush the dry pile.', ['Long plush faux-fur pile', 'Five selected neutral colours', 'Four runner sizes'], ['Soft sheepskin look', 'Edited neutral palette', 'Non-slip backing', 'All four sizes retained'], 'Add softness beside a bed, sofa or reading chair with a long-pile faux-sheepskin rug in an edited neutral palette.', 'White, beige, grey, coffee brown and khaki retain the most versatile choices while all four original sizes remain available.', [['Backing', 'Non-slip'], ['Shape', 'Sheepskin-style runner']], 'Long-pile faux-sheepskin rug with non-slip backing, five selected neutral colours and all four original sizes.', { allowedValues: { Kleur: ['Wit', 'Beige', 'Grijs', 'Koffie', 'Khaki'] } }),
  p('rond-vloerkleed-waaierpatroon-beige', 'Round Art Deco Fan Rug', 'round-art-deco-fan-rug', 'Rugs', '100% polypropylene with a non-slip backing', 'One round fan-pattern rug in the selected diameter.', 'Vacuum regularly using low suction. Blot spills immediately with a clean damp cloth. Do not machine wash or bleach. Professional cleaning is recommended.', ['Round statement shape', 'Art Deco fan pattern', 'Four generous diameters'], ['Sculptural circular format', 'Beige and black design', 'Four original sizes', 'Non-slip backing'], 'Create a strong focal point with a round rug featuring a graphic fan motif in warm beige and black.', 'Its circular outline softens rectangular rooms and furniture layouts, while four generous diameters make it suitable for bedrooms, dining areas and living rooms.', [['Shape', 'Round'], ['Pattern', 'Art Deco fan']], 'Round beige-and-black Art Deco fan rug in four generous diameters with a non-slip backing.'),
  p('lopertapijt-antislip-bloemendessin-vintage', 'Vintage Floral Hallway Runner', 'vintage-floral-hallway-runner', 'Rugs', 'Polyester surface with a non-slip TPR backing', 'One 60 × 230 cm hallway runner in the selected pattern.', 'Vacuum regularly using low suction. Machine wash cold on a gentle cycle. Do not bleach or tumble dry. Air dry flat before placing it on a clean, dry floor.', ['Soft low-profile surface', 'Four vintage floral patterns', 'Non-slip TPR backing'], ['Hallway-friendly proportions', 'Washable polyester surface', 'Four decorative patterns', 'Stable rubber backing'], 'Introduce pattern and softness to an entrance or hallway with a vintage-inspired floral runner in an easy-care low profile.', 'The 60 × 230 cm format suits long, narrow spaces, while the TPR backing supports stable placement on a clean, dry floor.', [['Dimensions', '60 × 230 cm'], ['Backing', 'Non-slip TPR']], 'Washable 60 × 230 cm vintage floral hallway runner with four patterns and a non-slip TPR backing.', { optionNameMap: { 'Aantal haken': 'Size', Thema: 'Pattern' }, valueMap: { 'Stijl A': 'Floral A', 'Stijl C': 'Floral C', 'Stijl D': 'Floral D', 'Stijl F': 'Floral F' } }),
  p('jute-deurmat-contrastrand-antislip', 'Natural Jute Doormat', 'natural-jute-doormat', 'Rugs', 'Natural jute with a non-slip backing', 'One braided jute doormat in the selected colour and size.', 'Vacuum regularly without a rotating brush. Blot spills immediately with a barely damp cloth. Do not soak or machine wash. Air dry flat.', ['Braided natural jute', 'Contrasting border', 'Three entrance sizes'], ['Warm natural texture', 'Two border colours', 'Three original sizes', 'Non-slip backing'], 'Give an entrance a warmer, more considered finish with a braided jute mat framed by a contrasting border.', 'The robust woven surface suits indoor entrances and covered porches, with three original sizes retained for compact and wider doorways.', [['Construction', 'Braided jute'], ['Placement', 'Indoor or covered entrance']], 'Braided natural-jute entrance mat with a contrasting border, non-slip backing and three sizes.'),
  p('diatomeeenaarde-badmat-sneldrogend-antislip', 'Quick-Dry Diatomite Bath Mat', 'quick-dry-diatomite-bath-mat', 'Bath Mats', 'Diatomite mineral composite with a non-slip backing', 'One rigid diatomite bath mat in the selected colour and size.', 'Wipe clean with a damp cloth and allow to dry upright. For reduced absorbency, lightly buff the dry surface with fine sandpaper and wipe away the dust. Do not machine wash, fold or soak.', ['Fast-absorbing mineral surface', 'Six colours', 'Three bathroom sizes'], ['Rapid surface drying', 'Firm low-profile construction', 'Non-slip backing', 'Easy wipe-clean care'], 'Keep the area beside a bath or shower feeling drier with a rigid mineral-composite mat that absorbs surface moisture quickly.', 'Its low-profile form wipes clean easily and comes in three practical sizes, while six colours make it straightforward to coordinate with tiles and towels.', [['Construction', 'Rigid mineral composite'], ['Backing', 'Non-slip']], 'Rigid quick-dry diatomite bath mat with a non-slip backing, six colours and three sizes.'),
  p('badmat-set-3-memoryfoam', 'Memory Foam Bath Mat Set – 3-Piece', 'memory-foam-bath-mat-set-3-piece', 'Bath Mats', 'Polyester velvet over polyurethane memory foam with a non-slip backing', 'Three coordinated bathroom mats: one contour toilet mat and two rectangular mats.', 'Machine wash cold on a gentle cycle. Do not bleach, iron or use fabric softener. Air dry flat and place only on a clean, dry floor.', ['Three coordinated mats', 'Cushioned memory-foam core', 'Non-slip backing'], ['Complete bathroom set', 'Soft velvet surface', 'Six colour options', 'Cushioned underfoot feel'], 'Coordinate the floor around a bath, sink and toilet with a three-piece memory-foam mat set in one consistent colour.', 'Each piece has a soft velvet surface over a cushioned core, while the shaped toilet mat and two rectangular mats cover the main bathroom zones.', [['Set size', 'Three bath mats'], ['Backing', 'Non-slip']], 'Three-piece memory-foam bathroom mat set with a velvet surface, non-slip backing and six colours.'),
  p('marokkaanse-badmat-antislip-sneldrogend', 'Moroccan Quick-Dry Bath Mat', 'moroccan-quick-dry-bath-mat', 'Bath Mats', '100% polyester with a non-slip TPR backing', 'One Moroccan-pattern bath mat in the selected colour and size.', 'Machine wash cold on a gentle cycle. Do not bleach or tumble dry. Air dry flat before placing it back on a clean, dry floor.', ['Decorative Moroccan pattern', 'Three colours and sizes', 'Non-slip TPR backing'], ['Patterned bathroom accent', 'Soft quick-drying surface', 'Three original sizes', 'Machine-washable design'], 'Add pattern to a neutral bathroom with a soft mat inspired by geometric Moroccan textiles.', 'Three sizes fit beside sinks, showers and baths, while the yellow, green and blue options provide a deliberate colour accent without changing permanent finishes.', [['Backing', 'Non-slip TPR'], ['Pattern', 'Moroccan-inspired geometric']], 'Quick-dry Moroccan-pattern bath mat in three colours and three sizes with a non-slip TPR backing.', { optionNameMap: { Grootte: 'Size' } }),
  p('handdoeken-set-6-katoen', 'Waffle Cotton Towel Set – 6-Piece', 'waffle-cotton-towel-set-6-piece', 'Towels', '100% cotton', 'Six matching waffle-weave towels in the selected size.', 'Machine wash at 40°C with similar colours before first use. Do not bleach or use fabric softener. Tumble dry on low or line dry.', ['Six towels in every set', 'Absorbent waffle weave', 'Four useful sizes'], ['Complete six-piece set', 'Breathable cotton texture', 'Quick-drying waffle construction', 'Kitchen and bathroom sizes'], 'Keep coordinated everyday towels ready with a six-piece cotton set woven in a light, absorbent waffle texture.', 'Four size choices cover face cloths, hand towels, tea-towel proportions and bath towels, with six matching pieces supplied in the selected format.', [['Set size', 'Six matching towels'], ['Construction', 'Waffle weave']], 'Six-piece 100% cotton waffle towel set offered in four useful sizes for kitchens and bathrooms.', { dropOptionNames: ['Pak'] }),
  p('luxe-katoenen-handdoekenset-badkamer', 'Luxury Cotton Towel Set – 3-Piece', 'luxury-cotton-towel-set-3-piece', 'Towels', '100% cotton', 'Three coordinated cotton towels: one bath towel and two smaller towels in the selected colour.', 'Machine wash at 40°C with similar colours before first use. Do not bleach or use fabric softener. Tumble dry on low or line dry.', ['Three coordinated towels', 'Soft absorbent cotton', 'Five colour choices'], ['Bath and hand-towel combination', 'Decorative woven border', 'Five bathroom colours', 'Guest-ready coordinated set'], 'Give a bathroom a coordinated finish with a three-piece cotton towel set combining one larger bath towel with two smaller towels.', 'The absorbent cotton construction and woven contrast border create an easy everyday set for personal use, guest bathrooms or gifting.', [['Set size', 'Three towels'], ['Contents', 'One bath towel and two smaller towels']], 'Three-piece cotton bathroom towel set with one bath towel, two smaller towels and five colour choices.'),
  p('microvezel-handdoeken-sneldrogend-3-pack', 'Quick-Dry Microfibre Towel Set – 3-Piece', 'quick-dry-microfibre-towel-set-3-piece', 'Towels', 'Polyester-polyamide microfibre', 'Three matching 40 × 60 cm microfibre towels.', 'Machine wash at 40°C with similar colours. Do not bleach, iron or use fabric softener. Tumble dry on low or line dry.', ['Three towels in every set', 'Compact 40 × 60 cm size', 'Quick-drying microfibre'], ['Lightweight three-piece pack', 'Fast moisture absorption', 'Low-bulk travel format', 'Lint-free surface'], 'Keep a compact, quick-drying towel ready for bathrooms, exercise, travel and practical household use with a matching three-piece set.', 'Each 40 × 60 cm towel folds down small, dries quickly and has a smooth microfibre surface that does not add unnecessary bulk to storage or luggage.', [['Set size', 'Three towels'], ['Dimensions', '40 × 60 cm each']], 'Three-piece quick-dry microfibre towel set with compact 40 × 60 cm towels for home, sport and travel.', { dropOptionNames: ['Aantal Lampen'] }),
  p('douchegordijn-zonder-ringen-wafeldoek', 'Ringless Waffle Shower Curtain', 'ringless-waffle-shower-curtain', 'Shower Curtains', '100% polyester waffle fabric with an integrated liner', 'One 180 × 188 cm ringless shower curtain with an integrated liner.', 'Machine wash cold on a gentle cycle. Do not bleach. Hang to dry fully after washing and keep the curtain extended between showers.', ['Ringless hanging design', 'Integrated inner liner', 'Hotel-style waffle texture'], ['No separate curtain rings needed', 'Clean textured surface', 'Four bathroom colours', 'Standard 180 × 188 cm size'], 'Create a clean hotel-inspired bathroom finish with a waffle-texture shower curtain that hangs without separate rings.', 'The integrated liner simplifies the setup and keeps the silhouette neat, while four colours allow the curtain to sit quietly with existing tiles and towels.', [['Dimensions', '180 × 188 cm'], ['Liner', 'Integrated']], 'Ringless 180 × 188 cm waffle shower curtain with an integrated liner and four colour choices.'),
  p('douchegordijn-linnen-bohemian-waterproof-kwastjes-badkamer', 'Boho Linen-Look Tassel Shower Curtain', 'boho-linen-look-tassel-shower-curtain', 'Shower Curtains', 'Jacquard linen-look fabric with a water-resistant coating', 'One tasselled shower curtain in the selected pattern and size.', 'Machine wash cold on a gentle cycle. Do not bleach or tumble dry. Hang to dry and keep fully extended between showers.', ['Woven check or stripe pattern', 'Decorative tasselled hem', 'Three original sizes'], ['Warm linen-look texture', 'Five selected patterns', 'Water-resistant finish', 'All sizes retained'], 'Soften a bathroom with a woven linen-look shower curtain combining restrained checks or stripes with a relaxed tasselled hem.', 'The range keeps five versatile beige, grey, brown, green and white designs while preserving all three original widths and lengths.', [['Finish', 'Tasselled hem'], ['Surface', 'Water-resistant coating']], 'Linen-look tassel shower curtain in five selected patterns and all three original sizes.', { allowedValues: { Kleur: ['Beige geruit', 'Grijs geruit', 'Bruin geruit', 'Groen geruit', 'Witte strepen'] } }),
  p('tafelloper-jute-30x180', 'Natural Jute Table Runner', 'natural-jute-table-runner', 'Table Linen', '100% natural jute', 'One 30 × 120 cm jute table runner in the selected edge style.', 'Shake out crumbs and spot clean with a barely damp cloth. Do not soak, machine wash or tumble dry. Air dry flat away from direct heat.', ['Natural woven jute', 'Two decorative edge styles', '30 × 120 cm format'], ['Warm organic texture', 'Lace or pompom edge', 'Dining and console styling', 'Reusable seasonal layer'], 'Bring natural texture to a dining table, console or sideboard with a woven jute runner in a compact, easy-to-style format.', 'Choose a knitted lace or classic pompom edge to make the neutral runner feel more refined or more playful for everyday and seasonal table settings.', [['Dimensions', '30 × 120 cm'], ['Edge styles', 'Knitted lace or classic pompom']], 'Natural 30 × 120 cm jute table runner with a choice of knitted-lace or pompom edging.'),
  p('placemat-set-pvc-wasbaar', 'Woven Placemat Set – 4-Piece', 'woven-placemat-set-4-piece', 'Table Linen', 'Woven PVC', 'Four matching woven placemats in the selected colour.', 'Wipe clean with a damp cloth after use. For deeper cleaning, rinse with mild soapy water and dry flat. Do not machine wash, fold or place directly on an open flame.', ['Four placemats in every set', 'Wipe-clean woven surface', 'Heat-resistant table layer'], ['Complete four-place setting', 'Brown or Silver finish', 'Water-resistant PVC weave', 'Everyday table protection'], 'Create a coordinated four-place setting with woven placemats that add texture while protecting the table during everyday meals.', 'The wipe-clean PVC surface handles spills more easily than fabric table linen, with Brown and Silver options for warm or cooler dining schemes.', [['Set size', 'Four placemats'], ['Care', 'Wipe clean']], 'Four-piece woven PVC placemat set in Brown or Silver with an easy-clean, water-resistant surface.'),
];

const KITCHEN_CARE = {
  ceramic: 'Wash before first use. Hand wash with warm water, mild detergent and a soft sponge, then dry thoroughly. Avoid sudden temperature changes and abrasive cleaners.',
  glass: 'Wash before first use. Hand wash with warm water, mild detergent and a soft sponge, then dry thoroughly. Avoid sudden temperature changes and impacts.',
  wood: 'Hand wash promptly with mild detergent and a soft cloth. Do not soak or place in a dishwasher. Dry upright and treat unfinished wood occasionally with food-grade mineral oil.',
  cutlery: 'Wash before first use. Hand wash with mild detergent and dry immediately to protect the finish. Do not use abrasive pads or leave soaking.',
  cookware: 'Wash before first use. Use low to medium heat and wooden or silicone utensils. Allow to cool before washing, avoid abrasive cleaners and dry thoroughly before storage.',
  appliance: 'Unplug and allow the appliance to cool fully before cleaning. Wipe the housing with a damp cloth and wash removable food-contact parts separately. Never immerse the electrical base or cable.',
  storage: 'Wash before first use with warm water and mild detergent. Dry every part completely before filling. Do not expose bamboo or wooden lids to prolonged soaking.',
  rack: 'Wipe or rinse after use, empty collected water and dry thoroughly. Clean periodically with mild detergent and avoid abrasive pads.',
  placemat: 'Wipe clean after use with a soft damp cloth and mild detergent. Dry flat. Do not machine wash, fold while wet or place in direct contact with an open flame.',
  mat: 'Wipe or rinse with mild detergent after use and allow to air dry completely. Do not bleach, tumble dry or place directly on a hot hob or open flame.',
};

const KITCHEN_BODY = {
  'Tableware & Serveware': 'Its considered proportions and tactile finish make everyday meals feel more composed while remaining easy to combine with simple table linen and glassware.',
  'Drinkware & Barware': 'It brings a more deliberate feel to daily drinks and relaxed entertaining, with a form that looks considered on an open shelf or laid table.',
  Cutlery: 'The coordinated finish creates a consistent place setting for everyday meals, dinner parties and seasonal gatherings.',
  'Cookware & Food Prep': 'The practical construction supports regular preparation and cooking while keeping the kitchen palette clean and considered.',
  'Kitchen Storage & Organisation': 'It helps reduce visual clutter and keeps frequently used kitchen items easier to reach, clean and return to their place.',
  'Kitchen Mats & Textiles': 'It protects the work surface from everyday splashes while adding a practical layer of colour and texture to the kitchen.',
  'Table Linen': 'The coordinated set adds colour and protection to the table while remaining easy to clean between everyday meals.',
};

function kp(sourceHandle, title, handle, collection, material, included, careKey, features, highlights, intro, overrides = {}) {
  const { extraSpecs = [], seo, ...productOverrides } = overrides;
  return p(
    sourceHandle, title, handle, collection, material, included, KITCHEN_CARE[careKey], features, highlights, intro,
    KITCHEN_BODY[collection], extraSpecs,
    seo || SELECTED_20_SEO[handle] || `${title} selected for considered kitchens, everyday dining and relaxed entertaining.`, productOverrides,
  );
}

const PREVIOUS_KITCHEN_PRODUCTS = [
  kp('serviesgoed-set-turquoise-handgemaakt', 'Rustic Turquoise Dinnerware Set – 11-Piece', 'rustic-turquoise-dinnerware-set-11-piece', 'Tableware & Serveware', 'Glazed porcelain', 'Eleven coordinated porcelain pieces including dinnerware and bowls.', 'ceramic', ['Complete 11-piece setting', 'Rich turquoise glaze', 'Coordinated plates and bowls'], ['Eleven matching pieces', 'Hand-finished appearance', 'Layered turquoise colour', 'Everyday or occasion dining'], 'Set a distinctive table with an eleven-piece porcelain collection finished in a rich turquoise glaze.', { dropOptionNames: ['Variant'], extraSpecs: [['Set size', '11 pieces']] }),
  kp('serviesgoed-set-melkwegstelsel-blauw', 'Blue Galaxy Dinnerware Set – 10-Piece', 'blue-galaxy-dinnerware-set-10-piece', 'Tableware & Serveware', 'Glazed ceramic', 'Ten coordinated ceramic dinnerware pieces.', 'ceramic', ['Complete 10-piece set', 'Deep blue galaxy glaze', 'Coordinated table setting'], ['Ten matching pieces', 'Layered blue finish', 'Decorative reactive look', 'Suitable for everyday dining'], 'Bring depth and colour to the table with a ten-piece ceramic set inspired by a blue night sky.', { dropOptionNames: ['Variant'], extraSpecs: [['Set size', '10 pieces']] }),
  kp('porseleinen-serviesset-4-delig', 'Artisan Porcelain Dinnerware Set – 4-Piece', 'artisan-porcelain-dinnerware-set-4-piece', 'Tableware & Serveware', 'Porcelain', 'Four coordinated porcelain dinnerware pieces.', 'ceramic', ['Four-piece place setting', 'Artisan colour pattern', 'Compact coordinated set'], ['Complete place setting', 'Hand-finished appearance', 'Easy to layer', 'Gift-friendly format'], 'Create an individual place setting with four coordinated porcelain pieces and a softly varied artisan finish.', { dropOptionNames: ['Variant'], extraSpecs: [['Set size', '4 pieces']] }),
  kp('handgemaakte-borden-porselein-4-delig', 'Bone China Plate Set – 4-Piece', 'bone-china-plate-set-4-piece', 'Tableware & Serveware', 'Bone china porcelain', 'Four matching porcelain plates.', 'ceramic', ['Four matching plates', 'Fine porcelain body', 'Clean versatile profile'], ['Four-piece set', 'Light refined appearance', 'Easy neutral styling', 'Everyday table upgrade'], 'Refresh an everyday table with four matching bone china plates in a clean, lightly refined profile.', { dropOptionNames: ['Variant'], extraSpecs: [['Set size', '4 plates']] }),
  kp('keramische-soepkommen-set-4-delig', 'Modern Ceramic Soup Bowl Set – 4-Piece', 'modern-ceramic-soup-bowl-set-4-piece', 'Tableware & Serveware', 'Glazed ceramic', 'Four matching ceramic bowls in the selected finish.', 'ceramic', ['Four bowls in every set', 'Deep versatile shape', 'Four modern finishes'], ['Soup and noodle friendly', 'Coordinated four-piece set', 'Matte and glazed looks', 'Easy table layering'], 'Serve soup, noodles and grain bowls in a coordinated set of four deep ceramic bowls.', { valueMap: { 'Mat Zwart': 'Matte Black' }, extraSpecs: [['Set size', '4 bowls']] }),
  kp('keramische-kommenset-modern-ambachtelijk', 'Artisan Ceramic Bowl Set – 4-Piece', 'artisan-ceramic-bowl-set-4-piece', 'Tableware & Serveware', 'Glazed ceramic', 'Four coordinated ceramic bowls in the selected finish.', 'ceramic', ['Four-piece bowl set', 'Artisan-inspired surface', 'Four considered finishes'], ['Made for ramen and salads', 'Coordinated place settings', 'Tactile ceramic finish', 'Everyday versatility'], 'Build an inviting place setting with four artisan-inspired bowls sized for ramen, salads and shared sides.', { valueMap: { 'Mat Zwart': 'Matte Black' }, extraSpecs: [['Set size', '4 bowls']] }),
  kp('keramische-serveerschaal-rustiek', 'Rustic Ceramic Serving Bowl', 'rustic-ceramic-serving-bowl', 'Tableware & Serveware', 'Glazed ceramic', 'One ceramic serving bowl in the selected size.', 'ceramic', ['Four useful sizes', 'Rustic glazed finish', 'Serving-friendly profile'], ['Small to statement sizes', 'Natural table texture', 'For salads and shared dishes', 'Easy neutral styling'], 'Choose the right scale for sides, salads or shared dishes with a rustic ceramic bowl offered in four sizes.'),
  kp('sculptural-porseleinen-serveerkom-modern', 'Sculptural Porcelain Serving Bowl', 'sculptural-porcelain-serving-bowl', 'Tableware & Serveware', 'Porcelain', 'One sculptural porcelain bowl in the selected size and colour.', 'ceramic', ['Sculptural modern form', 'Two sizes', 'Black or White finish'], ['Statement serving shape', 'Monochrome palette', 'Medium and Large sizes', 'Display-worthy profile'], 'Give fruit, desserts or shared dishes a stronger visual presence with a sculptural porcelain serving bowl.', { valueMap: { 'M (Wit)': 'Medium – White', 'M (Zwart)': 'Medium – Black', 'L (Wit)': 'Large – White', 'L (Zwart)': 'Large – Black' } }),
  kp('keramische-schelp-borden', 'Shell-Shaped Ceramic Plate', 'shell-shaped-ceramic-plate', 'Tableware & Serveware', 'Glazed ceramic', 'One shell-shaped ceramic plate in the selected colour.', 'ceramic', ['Sculptural shell shape', 'Three neutral colours', 'Starter-friendly format'], ['Coastal organic form', 'White, Black or Dark Brown', 'For starters and desserts', 'Decorative open-shelf piece'], 'Present starters, seafood or desserts on a ceramic plate with a softly sculpted shell outline.'),
  kp('houten-serveerkom-set-wit-stapelbaar', 'Scandinavian Wooden Serving Bowl Set – 2-Piece', 'scandinavian-wooden-serving-bowl-set-2-piece', 'Tableware & Serveware', 'Natural wood with a white finish', 'Two stackable wooden serving bowls.', 'wood', ['Two-piece serving set', 'Stackable form', 'Natural wood contrast'], ['Two coordinated bowls', 'Space-conscious storage', 'Scandinavian palette', 'Salad and fruit serving'], 'Combine warm wood grain with a clean white finish in a two-piece serving bowl set that stacks neatly.', { dropOptionNames: ['Variant'], extraSpecs: [['Set size', '2 bowls']] }),
  kp('bamboe-serveer-schaal-rond-naturel', 'Natural Bamboo Serving Bowl', 'natural-bamboo-serving-bowl', 'Tableware & Serveware', 'Natural bamboo', 'One round bamboo bowl in the selected size.', 'wood', ['Natural bamboo grain', 'Six graduated sizes', 'Lightweight serving form'], ['Six size options', 'Warm organic texture', 'Fruit and dry-food serving', 'Easy nested styling'], 'Add warm natural texture to the table with a lightweight bamboo bowl available in six graduated sizes.'),
  kp('houten-serveerschaal-set-8-vakjes', 'Round Wooden Appetiser Tray – 8 Compartments', 'round-wooden-appetiser-tray-8-compartments', 'Tableware & Serveware', 'Natural wood', 'One round serving tray with eight removable compartments.', 'wood', ['Eight removable sections', 'Round sharing format', 'Natural wooden finish'], ['Organised snack presentation', 'Removable compartments', 'Made for shared tables', 'Compact round footprint'], 'Arrange nuts, fruit, sweets or appetisers in eight defined sections with a round wooden sharing tray.', { dropOptionNames: ['Variant'], extraSpecs: [['Compartments', '8 removable sections']] }),
  kp('serveerplank-acaciahout-schaaltjes-mesjes', 'Acacia Cheese Board Serving Set', 'acacia-cheese-board-serving-set', 'Tableware & Serveware', 'Acacia wood, ceramic and stainless steel', 'One 33 cm acacia serving board with ceramic bowls and cheese utensils.', 'wood', ['Complete sharing-board set', 'Natural acacia base', 'Included bowls and utensils'], ['33 cm round format', 'Ready for cheese and dips', 'Mixed natural materials', 'Gift-friendly presentation'], 'Prepare an inviting cheese or appetiser course with an acacia board, ceramic bowls and matching serving utensils.', { dropOptionNames: ['Variant'], extraSpecs: [['Diameter', '33 cm']] }),
  kp('houten-serveerplank-acacia', 'Natural Acacia Serving Board', 'natural-acacia-serving-board', 'Tableware & Serveware', 'Natural acacia wood', 'One acacia serving board in the selected shape or the five-piece set.', 'wood', ['Natural acacia grain', 'Multiple serving shapes', 'Single boards or full set'], ['Six configurations', 'Breakfast and appetiser use', 'Warm natural finish', 'Table-to-kitchen versatility'], 'Serve breakfast, cheese or appetisers on a naturally grained acacia board in a choice of useful shapes.', { optionNameMap: { Kleur: 'Size or Set' }, valueMap: { '17,5 x 10,8 cm': '17.5 × 10.8 cm', '27,5 x 10,5 cm': '27.5 × 10.5 cm', '21 x 20,5 cm': '21 × 20.5 cm', '30,5 x 20 cm': '30.5 × 20 cm', 'Set van 5 stuks': 'Set of 5' } }),
  kp('mokkenset-keramiek-goud-geglazuurd', 'Gold Accent Ceramic Mug Set – 4-Piece', 'gold-accent-ceramic-mug-set-4-piece', 'Drinkware & Barware', 'Glazed ceramic with metallic-effect accents', 'Four matching ceramic mugs.', 'ceramic', ['Four mugs in every set', 'Metallic-effect detailing', 'Coordinated glazed finish'], ['Complete four-piece set', 'Decorative gold-tone accents', 'Coffee and tea ready', 'Gift-friendly presentation'], 'Make everyday coffee feel more considered with four glazed ceramic mugs finished with warm metallic-effect details.', { dropOptionNames: ['Titel'], extraSpecs: [['Set size', '4 mugs']] }),
  kp('keramische-kopjesset-handgemaakt-aardetinten', 'Earth-Tone Ceramic Coffee Set – 6-Piece', 'earth-tone-ceramic-coffee-set-6-piece', 'Drinkware & Barware', 'Glazed ceramic', 'Six coordinated ceramic coffee cups in the selected finish.', 'ceramic', ['Six cups in every set', 'Earth-tone palette', 'Hand-finished appearance'], ['Complete six-piece set', 'Four finish choices', 'Tactile glazed surface', 'Espresso and small coffee use'], 'Bring an earthy, crafted feel to coffee service with six coordinated ceramic cups in softly varied finishes.', { valueMap: { 'Wit Gespikkeld': 'Speckled White', 'Mat zwart': 'Matte Black', 'Bruin Verloop': 'Brown Ombré', 'Gemixte Set': 'Mixed Set' }, extraSpecs: [['Set size', '6 cups']] }),
  kp('keramische-espressokopjes-set-twee-stuks', 'Glazed Espresso Cup Set – 2-Piece', 'glazed-espresso-cup-set-2-piece', 'Drinkware & Barware', 'Glazed ceramic', 'Two matching 100 ml espresso cups in the selected finish.', 'ceramic', ['Two cups in every set', 'Compact 100 ml capacity', 'Nine finish choices'], ['Paired espresso service', 'Tactile ceramic glaze', 'Natural and colour options', 'Easy gifting format'], 'Serve espresso in a coordinated pair of compact glazed cups with a tactile handmade look.', { optionNameMap: { Thema: 'Colour' }, valueMap: { 'Natuurlijk eiken': 'Natural Oak', 'Helder wit': 'Bright White' }, extraSpecs: [['Capacity', '100 ml each']] }),
  kp('glazen-karafset-diamantrelief', 'Diamond Glass Carafe Set – 5-Piece', 'diamond-glass-carafe-set-5-piece', 'Drinkware & Barware', 'Pressed glass with a beechwood stopper', 'One carafe, four matching glasses and one stopper.', 'glass', ['Complete five-piece set', 'Diamond-cut texture', 'Four glass finishes'], ['Carafe and four glasses', 'Decorative relief surface', 'Water, juice or wine service', 'Display-worthy silhouette'], 'Create a coordinated drinks setting with a relief-cut glass carafe, four matching glasses and a warm beechwood stopper.', { optionNameMap: { Glaskleur: 'Glass Colour' }, valueMap: { Gerookt: 'Smoked', Transparant: 'Clear' }, extraSpecs: [['Set size', '1 carafe and 4 glasses']] }),
  kp('whisky-glazen-set-getextureerd', 'Textured Whisky Glass Set – 2-Piece', 'textured-whisky-glass-set-2-piece', 'Drinkware & Barware', 'Pressed glass', 'Two matching 300 ml whisky tumblers.', 'glass', ['Two glasses in every set', 'Textured tumbler surface', 'Generous 300 ml capacity'], ['Coordinated pair', 'Comfortable weighted form', 'Whisky and short drinks', 'Gift-friendly format'], 'Serve whisky or short mixed drinks in a matching pair of tactile 300 ml tumblers.', { dropOptionNames: ['Variant'], extraSpecs: [['Capacity', '300 ml each']] }),
  kp('draaibare-whiskyglazen-kristal-aroma', 'Spinning Crystal Whisky Glass Set', 'spinning-crystal-whisky-glass-set', 'Drinkware & Barware', 'Lead-free crystal glass', 'The selected quantity of spinning crystal whisky glasses in the chosen design.', 'glass', ['Spinning rounded base', 'Three cut-glass designs', 'Single or multi-piece sets'], ['Interactive rotating form', 'Lead-free crystal glass', 'Three statement patterns', 'One, two or four-piece options'], 'Add movement and light to whisky service with crystal glasses shaped to rotate gently on their rounded bases.', { optionNameMap: { Aantal: 'Set Size' }, valueMap: { 'Alle 3 Bundels': 'Set of All 3 Designs', '1 Stuks': '1 Piece', '2 Stuks': '2 Pieces', '4 Stuks': '4 Pieces' } }),
  kp('kristallen-wijnglazen-set-2-stuks', 'Crystal Wine Glass Set – 2-Piece', 'crystal-wine-glass-set-2-piece', 'Drinkware & Barware', 'Crystal glass with a metallic-effect finish', 'Two matching 520 ml wine glasses in the selected finish.', 'glass', ['Two glasses in every set', 'Generous 520 ml bowl', 'Gold or Silver finish'], ['Coordinated pair', 'Tall statement silhouette', 'Metallic-effect detail', 'Dinner and celebration use'], 'Bring a refined metallic accent to the table with two tall crystal wine glasses in Gold or Silver.', { valueMap: { Goud: 'Gold', Zilver: 'Silver' }, extraSpecs: [['Capacity', '520 ml each']] }),
  kp('wijnglazen-vier-seizoenen-handbeschilderd', 'Four Seasons Hand-Painted Wine Glass', 'four-seasons-hand-painted-wine-glass', 'Drinkware & Barware', 'Hand-painted glass', 'The selected stemmed or stemless wine glass, or the four-design set.', 'glass', ['Hand-painted tree motif', 'Four seasonal designs', 'Stemmed or stemless form'], ['Artist-led table accent', 'Winter through autumn designs', 'Two glass silhouettes', 'Four-piece seasonal set option'], 'Mark the changing seasons with a hand-painted tree motif offered on both stemmed and stemless wine glasses.', { optionNameMap: { Seizoen: 'Design', Uitvoering: 'Glass Style' }, valueMap: { Zomer: 'Summer', Lente: 'Spring', Herfst: 'Autumn', '4 stuks': 'Set of 4', 'Glas Zonder Steel': 'Stemless Glass', 'Glas Met Steel': 'Stemmed Glass' } }),
  kp('glazen-theepot-met-theezeef', 'Borosilicate Glass Teapot with Infuser', 'borosilicate-glass-teapot-with-infuser', 'Drinkware & Barware', 'Borosilicate glass with a stainless-steel infuser', 'One glass teapot with removable infuser in the selected capacity.', 'glass', ['Removable tea infuser', 'Three useful capacities', 'Clear heat-resistant glass'], ['550 to 1,300 ml sizes', 'Loose-leaf tea ready', 'Visible brewing colour', 'Clean modern profile'], 'Watch loose-leaf tea infuse through a clear borosilicate glass pot offered in three useful capacities.'),
  kp('thermoskan-houten-handgreep-1l-glas', 'Scandinavian Glass Thermos Jug – 1 L', 'scandinavian-glass-thermos-jug-1-litre', 'Drinkware & Barware', 'Double-wall glass with a wooden handle', 'One 1 litre insulated serving jug in the selected colour.', 'glass', ['One-litre capacity', 'Insulated double-wall body', 'Natural wooden handle'], ['Hot or cold drink service', 'Five colour choices', 'Scandinavian-inspired form', 'Table-friendly pour design'], 'Keep coffee, tea or water ready at the table in a one-litre insulated jug with a warm wooden handle.', { extraSpecs: [['Capacity', '1 litre']] }),
  kp('espressokan-aluminium-blauw-moka', 'Blue Aluminium Moka Pot', 'blue-aluminium-moka-pot', 'Drinkware & Barware', 'Aluminium', 'One stovetop moka pot in the selected capacity.', 'cookware', ['Classic stovetop brewing', '150 or 300 ml capacity', 'Rich blue finish'], ['Compact coffee ritual', 'Two useful sizes', 'Aluminium body', 'Easy kitchen display'], 'Prepare concentrated stovetop coffee in a classic aluminium moka pot finished in a distinctive blue.', { extraSpecs: [['Heat source', 'Gas, ceramic and electric stovetops; not suitable for induction without an adapter']] }),
  kp('japans-sakura-sake-serviesset', 'Sakura Ceramic Sake Set', 'sakura-ceramic-sake-set', 'Drinkware & Barware', 'Glazed ceramic with selected wood or bamboo tray', 'One sake carafe with the selected number of cups and tray configuration.', 'ceramic', ['Sakura floral motif', 'Ten set configurations', 'Small or Large carafe'], ['Two or four cup sets', 'Ceramic and natural trays', 'Warm or cold serving', 'Gift-worthy presentation'], 'Create a considered sake setting with a blossom-patterned ceramic carafe, matching cups and an optional serving tray.', { valueMap: { 'Kleine Karaf + 2 Kopjes': 'Small Carafe + 2 Cups', 'Grote Karaf + 2 Kopjes': 'Large Carafe + 2 Cups', 'Kleine Karaf + 4 Kopjes (Keramisch Dienblad)': 'Small Carafe + 4 Cups – Ceramic Tray', 'Kleine Karaf + 4 Kopjes (Rond Houten Dienblad)': 'Small Carafe + 4 Cups – Round Wooden Tray', 'Kleine Karaf + 4 Kopjes (Bamboe Dienblad)': 'Small Carafe + 4 Cups – Bamboo Tray', 'Kleine Karaf + 4 Kopjes (Bamboe Dienblad + Kandelaar)': 'Small Carafe + 4 Cups – Bamboo Tray & Candle Holder', 'Grote Karaf + 4 Kopjes (Keramisch Dienblad)': 'Large Carafe + 4 Cups – Ceramic Tray', 'Grote Karaf + 4 Kopjes (Rond Houten Dienblad)': 'Large Carafe + 4 Cups – Round Wooden Tray', 'Grote Karaf + 4 Kopjes (Bamboe Dienblad)': 'Large Carafe + 4 Cups – Bamboo Tray', 'Grote Karaf + 4 Kopjes (Bamboe Dienblad + Kandelaar)': 'Large Carafe + 4 Cups – Bamboo Tray & Candle Holder' } }),
  kp('matcha-theeset-bamboe-klopper-keramische-kom', 'Complete Matcha Tea Set – 6-Piece', 'complete-matcha-tea-set-6-piece', 'Drinkware & Barware', 'Glazed ceramic and natural bamboo', 'Six matcha-preparation pieces including a ceramic bowl and bamboo whisk.', 'ceramic', ['Complete six-piece set', 'Traditional bamboo whisk', 'Dedicated ceramic bowl'], ['Ready-to-use matcha ritual', 'Natural bamboo tools', 'Coordinated preparation set', 'Gift-friendly presentation'], 'Prepare matcha with a coordinated six-piece set centred on a ceramic bowl and traditional bamboo whisk.', { dropOptionNames: ['Title'], extraSpecs: [['Set size', '6 pieces']] }),
  kp('bestekset-rvs-modern-design', 'Modern Cutlery Set – 30-Piece', 'modern-cutlery-set-30-piece', 'Cutlery', '18/10 stainless steel with a coloured finish', 'Thirty coordinated cutlery pieces in the selected finish.', 'cutlery', ['Complete 30-piece set', '18/10 stainless steel', 'Four contemporary finishes'], ['Six full place settings', 'Gold, Black, Silver or Rose Gold', 'Clean modern profile', 'Coordinated dining table'], 'Create six coordinated place settings with a complete thirty-piece stainless-steel cutlery set.', { valueMap: { Goud: 'Gold', Zilver: 'Silver', Roségoud: 'Rose Gold' }, extraSpecs: [['Set size', '30 pieces']] }),
  kp('bestekset-rvs-houten-handgrepen', 'Japandi Cutlery Set with Wooden Handles', 'japandi-cutlery-set-with-wooden-handles', 'Cutlery', 'Stainless steel with wooden handles', 'The selected five, twenty or thirty-piece cutlery set.', 'cutlery', ['Warm wooden handles', 'Three set sizes', 'Minimal Japandi profile'], ['One to six place settings', 'Natural material contrast', 'Coordinated table styling', 'Five-piece place-setting format'], 'Combine polished stainless steel with warm wooden handles in a clean Japandi-inspired place setting.', { optionNameMap: { 'Kies je Bestekset': 'Set Size' }, valueMap: { '1 Set - 5-Delig': '1 Place Setting – 5 Pieces', '4 Sets - 20-Delig': '4 Place Settings – 20 Pieces', '6 Sets - 30-Delig': '6 Place Settings – 30 Pieces' } }),
  kp('bestekset-24-gravure-rvs', 'Engraved Cutlery Set – 24-Piece', 'engraved-cutlery-set-24-piece', 'Cutlery', 'Stainless steel with an engraved coloured finish', 'Twenty-four coordinated cutlery pieces in the selected colour.', 'cutlery', ['Complete 24-piece set', 'Decorative engraved finish', 'Three colour choices'], ['Six place settings', 'Black, White or Green', 'Detailed handle surface', 'Everyday and occasion use'], 'Bring subtle pattern to the table with twenty-four coordinated stainless-steel pieces finished with engraved handles.', { extraSpecs: [['Set size', '24 pieces']] }),
  kp('koekenpan-rvs-antiaanbak-inductie', 'Honeycomb Stainless Steel Frying Pan – 30 cm', 'honeycomb-stainless-steel-frying-pan-30-cm', 'Cookware & Food Prep', 'Stainless steel with a honeycomb cooking surface', 'One 30 cm frying pan.', 'cookware', ['Generous 30 cm diameter', 'Honeycomb cooking surface', 'Induction-compatible base'], ['Family-size cooking area', 'Stainless-steel body', 'Multi-hob versatility', 'Comfortable long handle'], 'Cook larger everyday portions in a 30 cm stainless-steel frying pan with a structured honeycomb surface.', { extraSpecs: [['Diameter', '30 cm']] }),
  kp('premium-rvs-braadpan-drielaags', 'Tri-Ply Stainless Steel Casserole Pan', 'tri-ply-stainless-steel-casserole-pan', 'Cookware & Food Prep', 'Tri-ply 304 stainless steel', 'One casserole pan in the selected diameter or the complete three-piece set.', 'cookware', ['Tri-ply steel construction', 'Three useful diameters', 'Complete set option'], ['Even heat distribution', '26, 28 and 30 cm sizes', 'Induction-compatible base', 'Professional clean finish'], 'Choose a single diameter or a coordinated three-piece set of tri-ply stainless-steel casserole pans.', { valueMap: { '3-delige set (26/28/30 cm)': '3-Piece Set – 26, 28 & 30 cm' } }),
  kp('titanium-koekenpan-gehamerd-deksel', 'Hammered Titanium-Coated Frying Pan with Lid', 'hammered-titanium-coated-frying-pan-with-lid', 'Cookware & Food Prep', 'Titanium-coated metal with a glass lid', 'One frying pan with glass lid in the selected diameter.', 'cookware', ['Hammered cooking surface', 'Glass lid included', 'Three pan sizes'], ['26, 28 or 30 cm', 'Induction-compatible base', 'Covered cooking option', 'Distinctive hammered finish'], 'Fry, sauté and finish covered dishes in a hammered titanium-coated pan supplied with a matching glass lid.', { valueMap: { '26cm met deksel': '26 cm with Lid', '28cm met deksel': '28 cm with Lid', '30cm met deksel': '30 cm with Lid' } }),
  kp('snelkookpan-anti-aanbaklaag-gezond-koken', 'Compact Pressure Cooker – 3.5 L', 'compact-pressure-cooker-3-5-litre', 'Cookware & Food Prep', 'Aluminium alloy with a non-stick cooking surface', 'One 3.5 litre pressure cooker in the selected colour.', 'cookware', ['Compact 3.5 litre capacity', 'Pressure and slow-cook functions', 'Two colour choices'], ['Space-conscious family size', 'Green or Red finish', 'Covered one-pot cooking', 'Fast everyday meal prep'], 'Prepare soups, stews and one-pot meals in a compact 3.5 litre pressure cooker offered in two colours.', { extraSpecs: [['Capacity', '3.5 litres']], extraTags: ['PL Compliance Review Required'] }),
  kp('elektrische-rijstkoker-multifunctioneel-draagbaar', 'Multifunctional Rice Cooker – 1.8 L', 'multifunctional-rice-cooker-1-8-litre', 'Cookware & Food Prep', 'Electric appliance with a removable non-stick cooking pot', 'One 1.8 litre electric rice cooker with removable inner pot.', 'appliance', ['Compact 1.8 litre capacity', 'Multi-function cooking', 'Removable inner pot'], ['Rice, steaming and one-pot use', 'Green or Blue finish', 'Countertop-friendly size', 'Simple everyday meal prep'], 'Cook rice, steam ingredients and prepare compact one-pot meals in a 1.8 litre countertop cooker.', { extraSpecs: [['Capacity', '1.8 litres']], extraTags: ['PL Electrical Compliance Review Required'] }),
  kp('rookvrije-elektrische-grillplaat-28cm', 'Smokeless Electric Grill – 28 cm', 'smokeless-electric-grill-28-cm', 'Cookware & Food Prep', 'Electric appliance with a coated 28 cm grill plate', 'One 28 cm electric tabletop grill.', 'appliance', ['28 cm cooking surface', 'Tabletop electric format', 'Low-smoke grilling design'], ['Indoor meal preparation', 'Compact round plate', 'Easy shared-table cooking', 'Countertop-friendly footprint'], 'Bring tabletop grilling indoors with a compact 28 cm electric plate designed for shared meals and everyday cooking.', { dropOptionNames: ['Variant'], extraSpecs: [['Cooking diameter', '28 cm']], extraTags: ['PL Electrical Compliance Review Required'] }),
  kp('elektrische-zwanenhals-waterkoker-rvs', 'Precision Gooseneck Kettle – 0.8 L', 'precision-gooseneck-kettle-0-8-litre', 'Cookware & Food Prep', 'Stainless steel electric appliance', 'One 0.8 litre electric gooseneck kettle.', 'appliance', ['Precision gooseneck spout', 'Compact 0.8 litre capacity', 'Temperature-control design'], ['Pour-over coffee friendly', 'Controlled water flow', 'Black stainless-steel body', 'Compact countertop size'], 'Pour with greater control for coffee and tea using a compact stainless-steel gooseneck kettle.', { dropOptionNames: ['Variant'], extraSpecs: [['Capacity', '0.8 litres']], extraTags: ['PL Electrical Compliance Review Required'] }),
  kp('roestvrijstalen-fluitketel-inductie', 'Stainless Steel Whistling Kettle', 'stainless-steel-whistling-kettle', 'Cookware & Food Prep', 'Stainless steel', 'One stovetop whistling kettle in the selected size and colour.', 'cookware', ['Classic whistle alert', 'Two practical capacities', 'Black or White finish'], ['Stovetop water heating', 'Induction-compatible base', 'Heat-resistant handle', 'Simple monochrome palette'], 'Heat water on the hob in a classic stainless-steel kettle with an audible whistle and comfortable handle.'),
  kp('snijplank-rubberhout-end-grain', 'End-Grain Rubberwood Cutting Board', 'end-grain-rubberwood-cutting-board', 'Cookware & Food Prep', 'Solid end-grain rubberwood', 'One reversible cutting and serving board in the selected size.', 'wood', ['End-grain construction', 'Two useful sizes', 'Reversible serving surface'], ['2.8 cm substantial depth', 'Warm checked grain', 'Preparation and serving use', 'Durable solid wood'], 'Prepare ingredients or present bread and appetisers on a substantial end-grain rubberwood board.', { optionNameMap: { Thema: 'Size' }, dropOptionNames: ['Aantal haken'], extraSpecs: [['Thickness', '2.8 cm']] }),
  kp('snijplank-notenhout-donker-serveerplank', 'Dark Walnut Cutting & Serving Board', 'dark-walnut-cutting-serving-board', 'Cookware & Food Prep', 'Solid walnut wood', 'One walnut cutting and serving board in the selected size.', 'wood', ['Rich walnut grain', 'Five serving sizes', 'Preparation-to-table design'], ['Five elongated formats', 'Dark natural finish', 'Bread and appetiser use', 'Display-worthy shape'], 'Move easily from preparation to presentation with a dark walnut board offered in five elongated sizes.'),
  kp('bamboe-snijplank-xxl-sapgroef', 'XXL Bamboo Cutting Board with Juice Groove', 'xxl-bamboo-cutting-board-with-juice-groove', 'Cookware & Food Prep', 'Natural bamboo', 'One extra-large reversible bamboo cutting board.', 'wood', ['Extra-large work surface', 'Integrated juice groove', 'Reversible bamboo design'], ['Generous prep area', 'Natural bamboo grain', 'Moisture-catching edge', 'Kitchen-to-serving versatility'], 'Create more preparation space with an extra-large bamboo board finished with a practical perimeter juice groove.', { dropOptionNames: ['Thema'] }),
  kp('voorraadpotten-keramiek-bamboe-deksel', 'Ceramic Storage Jar Set', 'ceramic-storage-jar-set', 'Kitchen Storage & Organisation', 'Glazed ceramic with bamboo lids', 'The selected two or three-piece set of matching storage jars.', 'storage', ['Two or three-piece set', 'Bamboo fitted lids', 'Coordinated ceramic bodies'], ['Tea and dry-goods storage', 'Natural material contrast', 'Countertop-friendly design', 'Two set-size options'], 'Organise tea, coffee, spices or dry ingredients in a coordinated ceramic jar set topped with bamboo lids.', { optionNameMap: { 'Aantal Lampen': 'Set Size' }, valueMap: { 'Set van 2 stuks': '2-Piece Set', 'Set van 3 stuks': '3-Piece Set' } }),
  kp('voorraadpot-glas-bamboe', 'Glass Storage Jar with Bamboo Lid', 'glass-storage-jar-with-bamboo-lid', 'Kitchen Storage & Organisation', 'Borosilicate glass with a bamboo lid', 'One glass storage jar in the selected capacity.', 'storage', ['Four useful capacities', 'Clear glass body', 'Natural bamboo lid'], ['750 to 2,100 ml sizes', 'Visible dry-goods storage', 'Calm open-shelf styling', 'Easy pantry coordination'], 'Keep dry ingredients visible and neatly contained in a clear glass jar with a warm bamboo lid.'),
  kp('voorraaddispenser-6-vakken-droge-voedingsmiddelen', 'Six-Compartment Dry Food Dispenser', 'six-compartment-dry-food-dispenser', 'Kitchen Storage & Organisation', 'Food-storage polypropylene', 'One six-compartment dry-food dispenser in the selected colour.', 'storage', ['Six divided compartments', 'Integrated dispensing design', 'Two neutral colours'], ['One-unit pantry organisation', 'Controlled dry-food access', 'White or Green finish', 'Space-conscious vertical format'], 'Consolidate cereals, grains or other dry ingredients in a single dispenser with six separate compartments.', { extraSpecs: [['Compartments', '6']] }),
  kp('afdruiprek-lekbak-keuken-afwas', 'Dish Rack with Drip Tray', 'dish-rack-with-drip-tray', 'Kitchen Storage & Organisation', 'Coated steel and polypropylene', 'One dish-drying rack with removable drip tray.', 'rack', ['Removable drip tray', 'Dedicated plate and utensil space', 'Compact countertop format'], ['Keeps water contained', 'Organised air drying', 'Easy tray emptying', 'Everyday sink-side storage'], 'Keep plates, glasses and cutlery organised as they dry with a structured rack and removable water tray.', { dropOptionNames: ['Uitvoering'] }),
  kp('opvouwbaar-afdruiprek-roestvrijstaal', 'Folding Stainless Steel Dish Rack', 'folding-stainless-steel-dish-rack', 'Kitchen Storage & Organisation', 'Stainless steel with coated details', 'One folding dish rack in the selected configuration.', 'rack', ['Folding space-saving frame', 'Single or two-tier options', 'Five configurations'], ['Compact storage between uses', 'White or Black finish', 'Flexible drying capacity', 'Sink-side organisation'], 'Create drying space when it is needed, then fold the stainless-steel rack down for easier storage.', { valueMap: { 'Wit dubbellaags': 'White Two-Tier', 'Zwart dubbellaags': 'Black Two-Tier', 'Wit set': 'White Set', 'Zwart set': 'Black Set' } }),
  kp('uitschuifbaar-afdruiprek-wastafel-roestvrijstaal', 'Expandable Over-Sink Drying Rack', 'expandable-over-sink-drying-rack', 'Kitchen Storage & Organisation', 'Stainless steel', 'One expandable over-sink drying rack in the selected size.', 'rack', ['Expandable width', 'Three sink-size ranges', 'Over-sink drainage'], ['Uses otherwise empty sink space', 'Small to Large formats', 'Stainless-steel construction', 'Drying and rinsing versatility'], 'Use the space above the sink for draining dishes or rinsed produce with an expandable stainless-steel rack.'),
  kp('keuken-werkblad-organizer-rek-2-lagen', 'Two-Tier Kitchen Counter Organiser', 'two-tier-kitchen-counter-organiser', 'Kitchen Storage & Organisation', 'Powder-coated steel with wood-effect shelves', 'One two-tier countertop organiser in the selected colour.', 'rack', ['Two storage levels', 'Compact vertical footprint', 'Three colour options'], ['Coffee-bar and spice storage', 'Open easy-reach shelves', 'Natural White, Black or Brown', 'Reduces countertop clutter'], 'Build useful vertical storage for mugs, coffee supplies or spices with a compact two-tier counter organiser.', { valueMap: { 'Natuurlijk wit': 'Natural White' } }),
  kp('placemats-kunstleer-dubbelzijdig-waterafstotend', 'Reversible Faux-Leather Placemat Set', 'reversible-faux-leather-placemat-set', 'Table Linen', 'Wipe-clean polyurethane faux leather', 'The selected four or eight-piece set of reversible placemats.', 'placemat', ['Reversible two-colour design', 'Four or eight-piece sets', 'Water-resistant surface'], ['Two looks in every mat', 'Four colour combinations', 'Wipe-clean dining layer', 'Complete table settings'], 'Change the colour balance of the table with reversible faux-leather placemats offered in coordinated sets of four or eight.', { optionNameMap: { Set: 'Set Size' }, valueMap: { 'Blauw-Geel': 'Blue–Yellow', 'Grijs-Khaki': 'Grey–Khaki', 'Grijs-Groen': 'Grey–Green', 'Rood-Zwart': 'Red–Black', '4 stuks': '4 Pieces', '8 stuks': '8 Pieces' } }),
  kp('bohemian-tafel-placemats-hittebestendig', 'Bohemian Heat-Resistant Placemat Set', 'bohemian-heat-resistant-placemat-set', 'Table Linen', 'Woven polyester', 'The selected four or six-piece set of woven placemats.', 'placemat', ['Warm bohemian pattern', 'Four or six-piece sets', 'Heat-resistant table layer'], ['Coordinated natural palette', 'Complete place settings', 'Textured woven surface', 'Everyday table protection'], 'Bring pattern and warmth to everyday dining with a coordinated set of woven bohemian placemats.', { optionNameMap: { 'Aantal Lampen': 'Set Size' }, valueMap: { '4-delig': '4-Piece Set', '6-delig': '6-Piece Set' } }),
];

const PREVIOUS_SELECTED_20_PRODUCTS = [
  p('badmat-abstract-patroon-antislip', 'Abstract Pattern Bath Mat', 'abstract-pattern-bath-mat', 'Bath Mats', 'Polyester and acrylic blend with a non-slip backing', 'One bath mat in the selected colour and size.', 'Machine wash cold on a gentle cycle. Do not bleach or tumble dry. Air dry flat before placing on a clean, dry floor.', ['Soft polyester-acrylic surface', 'Four abstract colourways', 'Three bathroom sizes'], ['Graphic abstract design', 'Soft absorbent surface', 'Non-slip backing', 'Machine washable'], 'Bring a graphic accent to the bathroom floor with a soft abstract-pattern mat.', 'Choose from four expressive colours and three sizes to suit the space beside a sink, bath or shower.', [['Backing', 'Non-slip'], ['Sizes', '40 × 60, 45 × 70 and 50 × 80 cm']], 'Abstract-pattern bath mat in four colours and three sizes, with a soft washable surface and non-slip backing.', { valueMap: { 'Klein 40 x 60 cm': '40 × 60 cm', 'Middel 45 x 70 cm': '45 × 70 cm', 'Groot 50 x 80 cm': '50 × 80 cm' } }),
  p('antislip-badmat-88x40-cm', 'Pebble Texture Bath Mat', 'pebble-texture-bath-mat', 'Bath Mats', 'Flexible PVC with a raised pebble texture', 'One 70 × 36 cm bath mat in the selected colour.', 'Rinse after use and hang to dry completely. Clean periodically with mild detergent. Do not machine wash or expose to direct heat.', ['Raised pebble texture', 'Four colour choices', 'Flexible 70 × 36 cm format'], ['Textured underfoot feel', 'Drainage between raised pebbles', 'Easy rinse-clean surface', 'Four finishes'], 'Add a textured layer inside the bath or shower with a flexible pebble-pattern mat.', 'The raised surface and open spaces between the pebbles offer a comfortable place to stand while allowing water to pass through.', [['Dimensions', '70 × 36 cm'], ['Surface', 'Raised pebble texture']], 'Flexible 70 × 36 cm pebble-texture PVC bath mat in four finishes.', { dropOptionNames: ['Maat'] }),
  kp('wokpan-met-stoommand', 'Wok Pan with Steamer Basket', 'wok-pan-with-steamer-basket', 'Cookware & Food Prep', 'Non-stick coated metal pan with a steamer basket', 'One 30 cm wok pan and one steamer basket.', 'cookware', ['Wok and steamer in one set', '30 cm cooking surface', 'Suitable for induction and gas'], ['Stir-fry or steam', 'Non-stick cooking surface', 'Included steamer basket', 'Works on induction and gas'], 'Prepare stir-fries and steamed dishes with a 30 cm wok pan supplied with its own steamer basket.', { dropOptionNames: ['Title'], extraSpecs: [['Diameter', '30 cm'], ['Cooktop compatibility', 'Induction and gas']] }),
  p('sierkussenhoes-fluweel-45x45', 'Velvet Cushion Cover', 'velvet-cushion-cover', 'Cushion Covers', 'Polyester velvet', 'One cushion cover in the selected size and colour. Cushion insert is not included.', 'Machine wash cold on a gentle cycle with the zip closed. Do not bleach or tumble dry. Line dry and brush the pile gently after drying.', ['Soft velvet surface', 'Three cushion sizes', 'Twelve colour choices'], ['Soft subtle sheen', 'Zip closure', 'Square and lumbar formats', 'Easy to layer'], 'Give a sofa, chair or bed a softer finish with a velvet cushion cover in a rich choice of colours.', 'Choose a square or rectangular format and combine several tones for a layered arrangement.', [['Closure', 'Zip'], ['Insert', 'Not included']], 'Polyester velvet cushion cover in three sizes and twelve colours, with a zip closure.', { valueMap: { 'Rechthoek - 30 x 50 cm': '30 × 50 cm', 'Vierkant - 45 x 45 cm': '45 × 45 cm', 'Vierkant - 50 x 50 cm': '50 × 50 cm', Lichtroze: 'Light Pink', Donkerroze: 'Dark Pink', Aquablauw: 'Aqua Blue', Turkoois: 'Turquoise', Marineblauw: 'Navy Blue', 'Diep Rood': 'Deep Red' } }),
  kp('handgeblazen-regenboog-wijnglazen-set-van-6-sansoti', 'Rainbow Wine Glass Set – 6-Piece', 'rainbow-wine-glass-set-6-piece', 'Drinkware & Barware', 'Hand-blown coloured glass', 'Six coloured wine glasses.', 'glass', ['Six glasses in every set', 'Hand-blown glass', 'Mixed rainbow colours'], ['Complete six-glass set', 'Colourful table accent', 'Fine glass finish', 'Suitable for relaxed entertaining'], 'Set the table with six hand-blown wine glasses in an expressive mix of colours.', { dropOptionNames: ['Title'], extraSpecs: [['Set size', 'Six glasses']] }),
  kp('japanse-wabi-sabi-theeset-thee-warmer', 'Wabi Sabi Tea Set with Warmer', 'wabi-sabi-tea-set-with-warmer', 'Drinkware & Barware', 'Glazed ceramic with a wooden teapot handle', 'One teapot, two cups, one tray and one tea warmer. Fuel is not included.', 'ceramic', ['Teapot and two cups', 'Matching tray and warmer', 'Textured ceramic glaze'], ['Complete tea setting', 'Warm natural finish', 'Wooden teapot handle', 'Thoughtful serving set'], 'Make tea service feel more considered with a textured ceramic set complete with its own tray and warmer.', { dropOptionNames: ['Title'], extraSpecs: [['Set contents', 'Teapot, two cups, tray and warmer']] }),
  p('absorberende-keukenmat-antislip-microvezel', 'Microfibre Kitchen Floor Mat', 'microfibre-kitchen-floor-mat', 'Kitchen Mats & Textiles', 'Absorbent microfibre surface with a non-slip backing', 'One 50 × 60 cm kitchen floor mat in the selected design.', 'Machine wash cold on a gentle cycle. Do not bleach or tumble dry. Air dry flat before placing on a clean, dry floor.', ['Absorbent microfibre surface', 'Seven colour and pattern choices', 'Compact floor format'], ['Soft standing surface', 'Non-slip backing', 'Machine washable', '50 × 60 cm size'], 'Place an absorbent microfibre mat at the sink or prep area to soften a hard kitchen floor.', 'The compact size gives everyday splashes a practical landing place while seven designs add colour or pattern.', [['Dimensions', '50 × 60 cm'], ['Placement', 'Kitchen floor']], 'Absorbent 50 × 60 cm microfibre kitchen floor mat with a non-slip backing in seven designs.', { optionNameMap: { Kleur: 'Design' }, dropOptionNames: ['Diameter'], valueMap: { Drakengroen: 'Dragon Green', '1 Hond Crèmewit': 'One Dog Cream', '3 Honden Crèmewit': 'Three Dogs Cream', Zomermoesson: 'Summer Monsoon' } }),
  p('absorberende-keukenloper-antislip-wasbaar', 'Washable Absorbent Kitchen Runner', 'washable-absorbent-kitchen-runner', 'Kitchen Mats & Textiles', 'Polyester surface with a rubber backing', 'One kitchen floor runner in the selected colour and size.', 'Machine wash cold on a gentle cycle. Do not bleach or tumble dry. Air dry flat before placing on a clean, dry floor.', ['Absorbent polyester surface', 'Four runner lengths', 'Rubber-backed grip'], ['Comfort beside the sink', 'Two neutral colours', 'Washable construction', 'Four practical lengths'], 'Add a soft, absorbent runner to the space beside a kitchen counter or sink.', 'The woven-look surface works in kitchens, utility rooms and entrances, with four lengths for narrow and extended floor areas.', [['Backing', 'Rubber'], ['Width', '45 cm']], 'Washable absorbent kitchen runner with a rubber backing, two colours and four lengths.', { optionNameMap: { 'Aantal haken': 'Size' }, valueMap: { 'Natuurlijk eiken': 'Natural Oak' } }),
  p('rond-vloerkleed-zwart-patroon-plush', 'Round Black Patterned Rug', 'round-black-patterned-rug', 'Rugs', 'Soft plush textile surface', 'One round rug in the selected design and diameter.', 'Vacuum regularly using low suction. Blot spills promptly with a clean damp cloth. Do not bleach or machine wash. Air dry flat.', ['Round statement shape', 'Seven black patterned designs', 'Three diameters'], ['Soft plush texture', 'Graphic monochrome style', 'Seven motif choices', '80, 100 or 120 cm diameter'], 'Create a focal point with a round plush rug in a graphic black patterned design.', 'Seven motifs and three diameters make it easy to choose a scale that suits a bedside space, reading corner or living area.', [['Shape', 'Round'], ['Diameters', '80, 100 and 120 cm']], 'Round black patterned plush rug in seven designs and three diameters.', { optionNameMap: { Uitvoering: 'Design', Diameter: 'Size' }, valueMap: { 'Variant A': 'Design A', 'Variant B': 'Design B', 'Vorm C': 'Design C', 'Vorm D': 'Design D', 'Model E': 'Design E', 'Vorm F': 'Design F', 'Vorm G': 'Design G', '80 × 80 cm': '80 cm diameter', '100 × 100 cm': '100 cm diameter', '120 × 120 cm': '120 cm diameter' } }),
  p('boho-vloerkleed-geel-wol-ruit', 'Yellow Check Wool Rug', 'yellow-check-wool-rug', 'Rugs', '100% wool', 'One yellow checked wool rug in the selected format.', 'Vacuum regularly without a rotating brush. Blot spills promptly with a clean, barely damp cloth. Do not soak or machine wash. Professional cleaning is recommended.', ['Handwoven wool texture', 'Warm yellow check pattern', 'Two format choices'], ['Natural wool feel', 'Graphic checked design', 'Handwoven character', 'Two formats'], 'Bring colour and texture to a room with a handwoven yellow checked wool rug.', 'The warm pattern adds a relaxed focal point in a bedroom or living space, with two original format choices.', [['Pattern', 'Yellow check'], ['Construction', 'Handwoven']], 'Handwoven 100% wool rug with a yellow check pattern in two formats.', { optionNameMap: { Diameter: 'Format' }, valueMap: { 'Vorm S': 'Small', 'Vorm M': 'Medium' } }),
  kp('placemats-4-stuks-pvc', 'Woven Look Placemat Set – 4-Piece', 'woven-look-placemat-set-4-piece', 'Table Linen', 'Woven PVC', 'Four matching 30 × 45 cm placemats in the selected colour.', 'placemat', ['Four placemats in every set', 'Wipe-clean woven surface', '30 × 45 cm format'], ['Complete four-place setting', 'Brown or Silver choice', 'Easy-clean PVC weave', 'Everyday table protection'], 'Set four places with woven-look placemats that add texture to everyday dining.', { extraSpecs: [['Set size', 'Four placemats'], ['Dimensions', '30 × 45 cm']] }),
  kp('decoratief-dienblad-agaatprint-blauw', 'Blue Agate Print Serving Tray', 'blue-agate-print-serving-tray', 'Tableware & Serveware', 'Glass surface with a stainless-steel frame', 'One serving tray in the selected shape and frame finish.', 'glass', ['Blue agate print under glass', 'Round or rectangular shape', 'Gold or silver-tone frame'], ['Decorative blue pattern', 'Smooth glass surface', 'Three configurations', 'Serving or display use'], 'Serve drinks or arrange decorative objects on a glass tray with a blue agate-inspired print.', { optionNameMap: { Stijl: 'Shape & Finish' }, valueMap: { 'Rechthoekig Goud': 'Rectangular Gold', 'Rechthoekig Zilver': 'Rectangular Silver', 'Rond Goud': 'Round Gold' }, extraSpecs: [['Rectangular size', '42 × 27 cm'], ['Round size', '36 cm diameter']] }),
  kp('keramische-serveerschaal-wolkvorm', 'Cloud-Shaped Ceramic Serving Dish', 'cloud-shaped-ceramic-serving-dish', 'Tableware & Serveware', 'Glazed ceramic', 'One cloud-shaped serving dish in the selected colour and size.', 'ceramic', ['Soft cloud-like outline', 'Black or White glaze', 'Two dish sizes'], ['Organic serving shape', '16 or 20 cm choice', 'Smooth glazed finish', 'Easy table styling'], 'Give small dishes and shared snacks a distinctive setting with a cloud-shaped ceramic serving dish.', { optionNameMap: { Variant: 'Colour & Size' }, valueMap: { 'Wit 16 cm': 'White 16 cm', 'Wit 20 cm': 'White 20 cm', 'Zwart 16 cm': 'Black 16 cm', 'Zwart 20 cm': 'Black 20 cm' }, extraSpecs: [['Sizes', '16 and 20 cm']] }),
  kp('houten-schaal-acaciahout-handbeschilderd', 'Painted Acacia Serving Bowl', 'painted-acacia-serving-bowl', 'Tableware & Serveware', 'Acacia wood with a painted finish', 'One acacia wood bowl in the selected size.', 'wood', ['Acacia wood grain', 'Hand-painted finish', 'Six bowl sizes'], ['Warm natural material', 'Decorative painted detail', 'Six serving sizes', 'Individual wood-grain variation'], 'Add natural warmth to the table with a hand-painted acacia wood bowl.', { dropOptionNames: ['Kristaltype'], extraSpecs: [['Sizes', '10 × 6 to 25 × 8 cm']] }),
  kp('bordenset-4-stuks-porselein-handgeschilderd-toscaans-20cm-sansoti', 'Tuscan Porcelain Plate Set – 4-Piece', 'tuscan-porcelain-plate-set-4-piece', 'Tableware & Serveware', 'Hand-painted porcelain', 'Four 20 cm porcelain plates.', 'ceramic', ['Four plates in every set', 'Blue and gold floral pattern', '20 cm diameter'], ['Coordinated four-plate set', 'Hand-painted character', 'Tuscan-inspired design', 'Breakfast or dessert size'], 'Bring a blue and gold floral accent to the table with four Tuscan-inspired porcelain plates.', { dropOptionNames: ['Title'], extraSpecs: [['Set size', 'Four plates'], ['Diameter', '20 cm']] }),
  p('fleeceplaid-boogpatroon-microvezel', 'Arch Pattern Fleece Throw', 'arch-pattern-fleece-throw', 'Throws & Blankets', 'Polyester microfibre fleece', 'One fleece throw in the selected colour and size.', 'Machine wash cold on a gentle cycle. Do not bleach or iron. Tumble dry on low or line dry.', ['Raised arch texture', 'Five soft colours', 'Three throw sizes'], ['Soft lightweight fleece', 'Textured arch design', 'Sofa and bed sizes', 'Easy machine-wash care'], 'Layer a sofa or bed with soft fleece finished in a raised arch pattern.', 'Five muted colours and three sizes make this a flexible extra layer for an armchair, sofa or bed.', [['Pattern', 'Raised arches'], ['Sizes', '100 × 150, 150 × 200 and 200 × 230 cm']], 'Soft microfibre fleece throw with a raised arch pattern in five colours and three sizes.', { valueMap: { 'Mokka Taupe': 'Mocha Taupe', 'Leisteen grijs': 'Slate Grey', Poederblauw: 'Powder Blue', Zandsteenbeige: 'Sandstone Beige' } }),
  p('handgebreide-plaid-chevron-patroon', 'Chevron Knit Throw', 'chevron-knit-throw', 'Throws & Blankets', 'Soft knitted textile', 'One chevron-pattern throw in the selected colour and size.', 'Wash cold on a gentle cycle or hand wash. Do not bleach or tumble dry. Dry flat and gently reshape the fringe.', ['Chevron knit pattern', 'Fringed edges', 'Three generous sizes'], ['Decorative zigzag design', 'Four colour options', 'Soft textured knit', 'Sofa or bed layering'], 'Introduce texture and movement with a chevron-pattern knitted throw finished with fringe.', 'The graphic knit and three sizes work as an inviting layer across a sofa, armchair or bed.', [['Finish', 'Fringed edges'], ['Sizes', '127 × 180, 130 × 230 and 180 × 260 cm']], 'Chevron-pattern knitted throw with fringed edges in four colours and three sizes.', { optionNameMap: { Diameter: 'Size' }, valueMap: { Meerkleurig: 'Multicolour', Bamboe: 'Bamboo' } }),
  p('fluwelen-plaid-madelief-dubbelzijdig', 'Reversible Daisy Velvet Throw', 'reversible-daisy-velvet-throw', 'Throws & Blankets', 'Polyester velvet face, sherpa-style reverse and microfibre fill', 'One reversible throw in the selected size.', 'Machine wash cold on a gentle cycle. Do not bleach or iron. Air dry thoroughly.', ['Daisy-pattern velvet face', 'Soft sherpa-style reverse', 'Two generous sizes'], ['Two tactile sides', 'Cheerful floral pattern', 'Layered quilted feel', 'Bed or sofa use'], 'Add a floral layer to a bed or sofa with a daisy-pattern throw that reverses to a soft sherpa-style side.', 'The two textures offer a choice of finish while the generous sizes suit larger seating and beds.', [['Construction', 'Velvet face, sherpa-style reverse and microfibre fill'], ['Sizes', '180 × 200 and 200 × 230 cm']], 'Reversible daisy-pattern velvet throw with a soft sherpa-style reverse in two sizes.'),
  p('gebreide-plaid-zigzag-franjes', 'Zigzag Fringe Knit Throw', 'zigzag-fringe-knit-throw', 'Throws & Blankets', 'Acrylic knit', 'One zigzag-pattern throw in the selected colour and size.', 'Machine wash cold on a gentle cycle. Do not bleach or tumble dry. Dry flat and gently reshape the fringe.', ['Graphic zigzag knit', 'Decorative fringe', 'Two throw sizes'], ['Soft acrylic texture', 'Three colours', 'Fringed finish', 'Easy sofa styling'], 'Bring a relaxed graphic accent to a sofa or bed with a soft zigzag knitted throw.', 'The fringed edge adds movement and the two available sizes suit a chair or a wider sofa.', [['Finish', 'Fringed edge'], ['Sizes', '127 × 152 and 130 × 200 cm']], 'Soft acrylic zigzag knitted throw with fringe in three colours and two sizes.', { valueMap: { Malietgroen: 'Green' } }),
  p('katoenen-handdoek-blauw-gestreept', 'Blue Striped Cotton Towel', 'blue-striped-cotton-towel', 'Towels', '100% combed cotton', 'One striped cotton towel in the selected format.', 'Machine wash at 40°C with similar colours before first use. Do not bleach or use fabric softener. Tumble dry on low or line dry.', ['Combed cotton feel', 'Blue striped jacquard look', 'Face or bath format'], ['Soft absorbent cotton', 'Two useful formats', 'Timeless blue stripe', 'Everyday bathroom textile'], 'Add a classic blue stripe to the bathroom with a soft cotton towel in a choice of two formats.', 'Choose the smaller face towel for daily routines or the larger bath towel after a shower.', [['Pattern', 'Blue stripe'], ['Formats', 'Face towel and bath towel']], '100% combed cotton blue striped towel in face and bath formats.', { optionNameMap: { Formaat: 'Size' }, valueMap: { Gezichtshanddoek: 'Face Towel', Badhanddoek: 'Bath Towel' } }),
];

const PRODUCTS = NEXT_20_PRODUCTS;

function p(sourceHandle, title, handle, collection, material, included, care, features, highlights, intro, body, extraSpecs, seo, overrides = {}) {
  return { sourceHandle, title, handle, collection, material, included, care, features, highlights, intro, body, extraSpecs, seo, ...overrides };
}

const VALUE_MAP = {
  'Olijfgroen': 'Olive Green', 'Wit': 'White', 'Grijs': 'Grey', 'Blauw': 'Blue', 'Groen': 'Green', 'Goudgeel': 'Golden Yellow',
  'Lavendel': 'Lavender', 'Oranje': 'Orange', 'Ivoor': 'Ivory', 'Lendenkussen 30 x 50 cm': 'Lumbar 30 × 50 cm',
  'Vierkant 45 x 45 cm': 'Square 45 × 45 cm', 'Zandsteen': 'Sandstone', 'Zacht Grijs': 'Soft Grey', 'Saliegroen': 'Sage Green',
  'Koffie Kleur': 'Coffee', 'Donkergrijs': 'Dark Grey', 'Lichtgrijs': 'Light Grey', 'Donker & Groen-Beige': 'Charcoal & Green-Beige',
  'Donkerblauw & Oranje': 'Navy & Orange', 'Naturel': 'Natural', 'Zwart': 'Black', 'Thema': 'Style', 'Legergroen': 'Army Green',
  'Lichtbruin': 'Light Brown', 'Roze': 'Pink', 'Grijsblauw': 'Blue Grey', 'Grijsblauw 2': 'Blue Grey 2', 'Grijsblauw 3': 'Blue Grey 3',
  'Legergroen 2': 'Army Green 2', 'Hemelsblauw': 'Sky Blue', 'Koffie': 'Coffee', 'Klein - 40 x 60 cm': '40 × 60 cm',
  'Middelgroot - 50 x 80 cm': '50 × 80 cm', 'Groot - 60 x 90 cm': '60 × 90 cm', 'Beige': 'Beige', 'Gray': 'Grey',
  'Light Gray': 'Light Grey', 'Purple': 'Purple', 'Rose Pink': 'Rose Pink', 'Red': 'Red', 'Yellow': 'Yellow', 'Pink': 'Pink', 'White': 'White',
  'Bruin': 'Brown', 'Zilver': 'Silver', 'Crème': 'Cream', 'Creme': 'Cream', 'Khaki': 'Khaki', 'Teal': 'Teal',
  'Huidskleur': 'Beige', 'Gebroken wit': 'Off White', 'Witte strepen': 'White Stripe', 'Beige geruit': 'Beige Check',
  'Grijs geruit': 'Grey Check', 'Bruin geruit': 'Brown Check', 'Groen geruit': 'Green Check', 'Wijnrood': 'Burgundy',
  'Donkergroen': 'Dark Green', 'Lichtgroen': 'Light Green', 'Kameel': 'Camel', 'Chocolade': 'Chocolate',
  'Champagne Bloesem': 'Champagne', 'Mint Fluistering': 'Mint', 'Terracotta Gloed': 'Terracotta',
  'Poeder Hemel': 'Powder Blue', 'Mauve Nevel': 'Mauve', 'Ivoorcrème': 'Ivory Cream',
  'Zandbeige': 'Sand Beige', 'Grafietgrijs': 'Graphite Grey', 'Zonnig Varen': 'Sunny Fern',
  'Middernachtelijk Blad': 'Midnight Leaf', 'Roze Esdoorn': 'Pink Maple',
  'Geel': 'Yellow', 'Saffierblauw': 'Sapphire Blue', 'Lichtblauw': 'Light Blue', 'Rookgrijs': 'Smoke Grey',
  'Rozerood': 'Rose Red', 'Diepblauw': 'Deep Blue', 'Lila Mist': 'Lilac Mist', 'Stormblauw': 'Storm Blue',
  'Leisteen Grijs': 'Slate Grey', 'Zandkleurig': 'Sand', 'Ivoorwit': 'Ivory White', 'Cacao': 'Cocoa',
  'Blush Roze': 'Blush Pink', 'Zandtint': 'Sand', 'Diep Roze': 'Deep Pink', 'Grijswit': 'Grey White',
  'Lichtpaars': 'Light Purple', 'Goud': 'Gold', 'Woestijnbeige': 'Desert Beige', 'Donkerblauw': 'Navy',
  'Gebreide kantenrand': 'Knitted Lace Edge', 'Klassieke pompomrand': 'Classic Pompom Edge',
  'Donkerbruin': 'Dark Brown', 'Goud': 'Gold', 'Roségoud': 'Rose Gold', 'Prisma': 'Prism', 'Rood': 'Red',
};

const OPTION_NAME_MAP = {
  Kleur: 'Colour', Maat: 'Size', Afmeting: 'Size', Afmetingen: 'Size', Grootte: 'Size', Stijl: 'Style', Thema: 'Style',
  'Kleur/Patroon': 'Colour/Pattern', Pak: 'Pack', Specificatie: 'Style', 'Aantal Lampen': 'Pack', Glaskleur: 'Glass Colour',
  Capaciteit: 'Capacity', Seizoen: 'Design', Uitvoering: 'Style', Diameter: 'Size', Aantal: 'Set Size', Set: 'Set Size',
};

function cleanSize(value) {
  return value.replace(/(\d)\s*[xX*]\s*(\d)/g, '$1 × $2').replace(/Cm\b/g, 'cm').replace(/(\d)\s*(ml|l)\b/gi, '$1 $2').replace(/\s+/g, ' ').trim();
}

function translateValue(value, spec) {
  return cleanSize(spec.valueMap?.[value] || VALUE_MAP[value] || value);
}

function translateOptionName(name, spec) {
  return spec.optionNameMap?.[name] || OPTION_NAME_MAP[name] || name;
}

function money(cents) {
  return (Number(cents || 0) / 100).toFixed(2);
}

function richText(text) {
  return JSON.stringify({ type: 'root', children: [{ type: 'paragraph', children: [{ type: 'text', value: text }] }] });
}

function detailsFromSource(spec, source) {
  const keptOptionIndices = source.options.map((option, index) => ({ option, index }))
    .filter(({ option }) => !(spec.dropOptionNames || []).includes(option.name));
  const variants = source.variants.filter((variant) => {
    if ((spec.excludeValues || []).some((excluded) => variant.options.includes(excluded))) return false;
    return source.options.every((option, index) => !spec.allowedValues?.[option.name] || spec.allowedValues[option.name].includes(variant.options[index]));
  });
  const optionNames = keptOptionIndices.map(({ option }) => translateOptionName(option.name, spec));
  const transformed = variants.map((variant, index) => ({
    sourceId: variant.id,
    index,
    values: keptOptionIndices.map(({ index: optionIndex }) => translateValue(variant.options[optionIndex], spec)),
    price: money(variant.price),
    compareAtPrice: variant.compare_at_price && variant.compare_at_price > variant.price ? money(variant.compare_at_price) : null,
    featuredImage: normalizeImageUrl(variant.featured_image?.src || variant.featured_image || ''),
  }));
  const seen = new Set();
  for (const variant of transformed) {
    const key = variant.values.join('\u0000');
    if (seen.has(key)) throw new Error(`Duplicate translated variant for ${spec.title}: ${variant.values.join(' / ')}`);
    seen.add(key);
  }
  const options = optionNames.map((name, optionIndex) => ({
    name,
    position: optionIndex + 1,
    values: [...new Set(transformed.map((variant) => variant.values[optionIndex]))],
  }));
  return { variants: transformed, options };
}

function validateCustomerOptions(spec, sourceDetails) {
  const unresolved = /\b(wit|zwart|bruin|groen|blauw|rood|goud|zilver|stuks|set van|kleine|grote|kopjes|karaf|dienblad|met deksel|dubbellaags|delig|natuurlijk|gespikkeld|verloop)\b/i;
  for (const option of sourceDetails.options) {
    if (unresolved.test(option.name) || option.values.some((value) => unresolved.test(value))) {
      throw new Error(`Untranslated customer option on ${spec.title}: ${option.name} = ${option.values.join(', ')}`);
    }
  }
}

function selectSourceImages(spec, source, sourceDetails) {
  const selected = [];
  for (const variant of sourceDetails.variants) {
    if (variant.featuredImage && !selected.includes(variant.featuredImage)) selected.push(variant.featuredImage);
  }
  for (const url of source.images) {
    if (selected.length >= MAX_IMAGES) break;
    const normalized = normalizeImageUrl(typeof url === 'string' ? url : url.src);
    if (!selected.includes(normalized)) selected.push(normalized);
  }
  return selected;
}

function optionSummary(options, matcher) {
  const option = options.find((item) => matcher.test(item.name));
  return option ? option.values.join(', ') : 'One size';
}

function description(spec) {
  return `<p>${spec.intro}</p><h2>Why Choose the ${spec.title}?</h2><p>${spec.body}</p>`;
}

function productMetafields(spec, sourceUrl, sourceDetails, images) {
  const sizes = optionSummary(sourceDetails.options, /size|colour & size/i);
  const colours = optionSummary(sourceDetails.options, /colour|style/i);
  const specs = [
    ['Product type', CATEGORY_MAP[spec.collection].productType],
    ['Material', spec.material],
    ...spec.extraSpecs,
  ];
  if (!spec.extraSpecs.some(([label]) => /size|dimension/i.test(label))) specs.push(['Available sizes', sizes]);
  if (!spec.extraSpecs.some(([label]) => /colour|design/i.test(label))) specs.push(['Available colours or designs', colours]);
  specs.push(['What is included', spec.included]);
  const useAnswer = spec.collection === 'Table Linen' ? 'Use it on a dining table, console or sideboard as a decorative and protective textile layer.'
    : spec.collection === 'Tableware & Serveware' ? 'Use it for everyday meals, shared dishes or relaxed entertaining at the dining table.'
      : spec.collection === 'Drinkware & Barware' ? 'Use it for serving coffee, tea, water or suitable cold drinks according to the product format.'
        : spec.collection === 'Cutlery' ? 'Use it to create coordinated place settings for everyday meals and gatherings.'
          : spec.collection === 'Cookware & Food Prep' ? 'Use it for suitable everyday food preparation or cooking, following the care and heat-source guidance supplied with the item.'
            : spec.collection === 'Kitchen Storage & Organisation' ? 'Use it to organise, store or air-dry suitable kitchen items on a stable surface.'
              : spec.collection === 'Kitchen Mats & Textiles' ? 'Place it on a clean, dry kitchen counter beside a sink, coffee station or dish-drying area.'
    : spec.collection === 'Rugs' ? 'Place it on a clean, dry floor in living rooms, bedrooms, hallways or other suitable indoor spaces.'
      : spec.collection === 'Bath Mats' ? 'Use it beside a bath, shower or sink on a clean, dry floor.'
        : spec.collection === 'Towels' ? 'The set is suitable for bathrooms, exercise, travel and guest use.'
          : spec.collection === 'Shower Curtains' ? 'Hang it around a bath or shower and keep it extended between uses so it can dry.'
            : spec.collection === 'Cushion Covers' ? 'Style it on sofas, armchairs and beds, either alone or layered with plain cushions.'
            : 'Use it as a comfortable layer on a sofa, armchair or bed.';
  const faqs = [
    ['What is it made from?', `It is made from ${spec.material.toLowerCase()}.`],
    ['Which sizes are available?', sizes === 'One size' ? 'This product is supplied in one standard size.' : `The available sizes are ${sizes}.`],
    ['What is included?', spec.included],
    ['How should I care for it?', spec.care],
    ['Where can I use it?', useAnswer],
  ];
  const descriptionImages = (images.length > 2 ? [images[1], images[2]] : images.slice(0, 2)).map((url, index) => ({
    url: `${url}${url.includes('?') ? '&' : '?'}width=800`,
    alt: `${spec.title}${index ? ' – texture and detail' : ' styled in an Eideris interior'}`,
  }));
  const fields = [
    ['pdp_profile', 'single_line_text_field', 'home-living'],
    ['product_features_one', 'single_line_text_field', spec.features[0]],
    ['product_features_two', 'single_line_text_field', spec.features[1]],
    ['product_features_three', 'single_line_text_field', spec.features[2]],
    ['short_title', 'single_line_text_field', spec.title],
    ['collection_title', 'single_line_text_field', spec.collection],
    ['material', 'single_line_text_field', spec.material],
    ['why_you_ll_love_it', 'rich_text_field', richText(spec.intro)],
    ['what_s_included', 'rich_text_field', richText(spec.included)],
    ['care', 'rich_text_field', richText(spec.care)],
    ['home_living_highlights', 'json', JSON.stringify(spec.highlights.map((title) => ({ title })))],
    ['home_living_specifications', 'json', JSON.stringify(specs.map(([label, value]) => ({ label, value })))],
    // Shipping and returns are shared, locale-keyed PDP accordions; this metafield holds product-specific rows only.
    ['home_living_details', 'json', JSON.stringify([{ title: 'Care', text: spec.care }, { title: 'What’s included', text: spec.included }])],
    ['home_living_benefits', 'json', JSON.stringify([{ title: spec.highlights[0], text: spec.body }, { title: 'Easy to style', text: useAnswer }])],
    ['product_faqs', 'json', JSON.stringify(faqs.map(([question, answer]) => ({ question, answer })))],
    ['home_living_style_quality', 'json', JSON.stringify(STYLE_QUALITY)],
    ['home_living_description_images', 'json', JSON.stringify(descriptionImages)],
    ['home_living_packed_with_care', 'json', JSON.stringify(PACKED_WITH_CARE)],
    ['source_product_url', 'url', sourceUrl],
  ];
  return fields.map(([key, type, value]) => ({ namespace: 'custom', key, type, value }));
}

async function main() {
  const ledger = readLedger();
  validateLedger(ledger);
  const sourceRecords = [];
  for (const spec of PRODUCTS) {
    const sourceUrl = `https://www.sansoti.com/products/${spec.sourceHandle}`;
    const response = await fetch(`${sourceUrl}.js`, { headers: { 'user-agent': 'Mozilla/5.0' } });
    if (!response.ok) throw new Error(`Sansoti source unavailable (${response.status}): ${sourceUrl}`);
    const source = await response.json();
    if (!source.available) throw new Error(`Sansoti source is not available: ${sourceUrl}`);
    const sourceDetails = detailsFromSource(spec, source);
    if (!sourceDetails.variants.length) throw new Error(`No importable variants: ${sourceUrl}`);
    validateCustomerOptions(spec, sourceDetails);
    const sourceImages = selectSourceImages(spec, source, sourceDetails);
    sourceRecords.push({ spec, source, sourceUrl, sourceDetails, sourceImages });
  }

  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const token = await getShopifyAccessToken(account.shopDomain, credentials.clientId, credentials.clientSecret);
  const state = await loadState(account.shopDomain, token.accessToken);
  validateState(state, sourceRecords);
  const handleChecks = await shopifyGraphQL(account.shopDomain, token.accessToken, `query SansotiHandlePreflight {
    ${sourceRecords.map(({ spec }, index) => `h${index}: productByHandle(handle: ${JSON.stringify(spec.handle)}) { id status }`).join('\n    ')}
  }`);
  assertGraphQL(handleChecks);
  for (const [index, { spec }] of sourceRecords.entries()) {
    const found = handleChecks.data[`h${index}`];
    const resumableDraft = state.products.find((item) => item.handle === spec.handle);
    if (found && (!resumableDraft || found.id !== resumableDraft.id)) {
      throw new Error(`Handle already belongs to a product outside this safe Draft batch: ${spec.handle}`);
    }
  }
  const plan = sourceRecords.map(({ spec, sourceUrl, sourceDetails, sourceImages }) => ({
    sourceUrl, title: spec.title, handle: spec.handle, collection: spec.collection,
    variants: sourceDetails.variants.length, images: sourceImages.length,
    action: state.products.some((item) => item.handle === spec.handle) ? 'refresh existing Draft' : 'create Draft',
  }));
  console.log(JSON.stringify({ mode: APPLY ? 'APPLY' : 'DRY RUN', products: plan, totals: { products: plan.length, variants: plan.reduce((sum, item) => sum + item.variants, 0), images: plan.reduce((sum, item) => sum + item.images, 0) } }, null, 2));
  if (!APPLY) return;

  const backupDir = backup({ state, sourceRecords, plan });
  console.log(`Backup: ${backupDir}`);
  const collectionMap = new Map(state.collections.map((item) => [item.handle, item]));

  for (const record of sourceRecords) {
    const existing = state.products.find((item) => item.handle === record.spec.handle);
    const product = existing || await createProduct(account.shopDomain, token.accessToken, record);
    await syncProduct(account.shopDomain, token.accessToken, product, record, collectionMap);
    console.log(`${existing ? 'Refreshed' : 'Created'}: ${record.spec.title}`);
  }

  const after = await loadState(account.shopDomain, token.accessToken);
  verify(after, sourceRecords);
  writeFileSync(path.join(backupDir, 'after-state.json'), JSON.stringify(after, null, 2));
  console.log(`Verified: ${PRODUCTS.length}/${PRODUCTS.length} products are Draft, use product.home-living, have exact collections, normalized variants, copied media and complete PDP metafields.`);
}

function readLedger() {
  const lines = readFileSync(LEDGER_PATH, 'utf8').trim().split(/\r?\n/);
  if (lines.shift() !== 'Product Link,Collection Created In') throw new Error('Import ledger must have exactly: Product Link,Collection Created In');
  return lines.map((line) => {
    const comma = line.indexOf(',');
    if (comma < 0 || line.indexOf(',', comma + 1) >= 0) throw new Error(`Ledger row must have exactly two columns: ${line}`);
    return { url: line.slice(0, comma), collection: line.slice(comma + 1) };
  });
}

function validateLedger(ledger) {
  const expected = new Map(PRODUCTS.map((item) => [`https://www.sansoti.com/products/${item.sourceHandle}`, item.collection]));
  if (new Set(ledger.map((item) => item.url)).size !== ledger.length) throw new Error('Import ledger contains duplicate product links.');
  const ledgerMap = new Map(ledger.map((item) => [item.url, item.collection]));
  for (const [url, collection] of expected) {
    if (ledgerMap.get(url) !== collection) throw new Error(`Current import is missing or mismatched in ledger: ${url},${collection}`);
  }
}

async function loadState(shopDomain, accessToken) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    query SansotiImportState {
      products(first: 250, query: "status:draft", sortKey: TITLE) {
        nodes {
          id title handle status templateSuffix vendor productType tags descriptionHtml seo { title description }
          options { id name values }
          variants(first: 250) { nodes { id title sku price compareAtPrice inventoryPolicy inventoryQuantity selectedOptions { name value } inventoryItem { tracked requiresShipping } } }
          collections(first: 30) { nodes { id title handle } }
          media(first: 50) { nodes { ... on MediaImage { id status image { url altText } } } }
          metafields(first: 100, namespace: "custom") { nodes { id namespace key type value } }
        }
      }
      collections(first: 100) { nodes { id title handle } }
    }
  `, {});
  assertGraphQL(result);
  return { products: result.data.products.nodes, collections: result.data.collections.nodes };
}

function validateState(state, records) {
  const collections = new Set(state.collections.map((item) => item.handle));
  for (const { spec, sourceUrl } of records) {
    for (const handle of CATEGORY_MAP[spec.collection].collections) if (!collections.has(handle)) throw new Error(`Missing collection: ${handle}`);
    const existing = state.products.find((item) => item.handle === spec.handle);
    if (!existing) continue;
    if (existing.status !== 'DRAFT' || existing.templateSuffix !== TEMPLATE_SUFFIX) throw new Error(`Existing handle is not a safe resumable Draft: ${spec.handle}`);
    const source = existing.metafields.nodes.find((item) => item.key === 'source_product_url')?.value;
    if (source && source !== sourceUrl) throw new Error(`Existing handle belongs to a different source: ${spec.handle}`);
  }
}

function backup(data) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const directory = path.join(path.dirname(fileURLToPath(import.meta.url)), 'backups', `sansoti-batch-import-${stamp}`);
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, 'before-state.json'), JSON.stringify(data.state, null, 2));
  writeFileSync(path.join(directory, 'source-snapshot.json'), JSON.stringify(data.sourceRecords, null, 2));
  writeFileSync(path.join(directory, 'plan.json'), JSON.stringify(data.plan, null, 2));
  writeFileSync(path.join(directory, 'import-ledger.csv'), readFileSync(LEDGER_PATH, 'utf8'));
  return directory;
}

async function createProduct(shopDomain, accessToken, record) {
  const { spec, sourceUrl, sourceDetails, sourceImages } = record;
  const category = CATEGORY_MAP[spec.collection];
  const input = {
    title: spec.title, handle: spec.handle, descriptionHtml: description(spec), vendor: 'Eideris', productType: category.productType,
    status: 'DRAFT', templateSuffix: TEMPLATE_SUFFIX, tags: [...new Set([...category.tags, ...(spec.extraTags || []), ...(SELECTED_20_TAGS[spec.handle] || [])])],
    seo: { title: `${spec.title} | Eideris`, description: SELECTED_20_SEO[spec.handle] || spec.seo },
    metafields: productMetafields(spec, sourceUrl, sourceDetails, sourceImages),
  };
  if (sourceDetails.options.length) {
    input.productOptions = sourceDetails.options.map((option) => ({ name: option.name, position: option.position, values: option.values.map((name) => ({ name })) }));
  }
  const media = sourceImages.map((originalSource, index) => ({ originalSource, alt: `${spec.title}${index ? ` – view ${index + 1}` : ''}`, mediaContentType: 'IMAGE' }));
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation CreateSansotiDraft($product: ProductCreateInput!, $media: [CreateMediaInput!]) {
      productCreate(product: $product, media: $media) {
        product { id title handle status templateSuffix variants(first: 10) { nodes { id selectedOptions { name value } } } }
        userErrors { field message }
      }
    }
  `, { product: input, media });
  assertGraphQL(result);
  assertUserErrors(result.data.productCreate.userErrors);
  return result.data.productCreate.product;
}

async function syncProduct(shopDomain, accessToken, product, record, collectionMap) {
  const { spec, sourceUrl, sourceDetails, sourceImages } = record;
  const category = CATEGORY_MAP[spec.collection];
  const current = await loadProduct(shopDomain, accessToken, product.id);
  const desiredCollections = category.collections.map((handle) => collectionMap.get(handle).id);
  const currentCollections = current.collections.nodes.map((item) => item.id);
  const collectionsToJoin = desiredCollections.filter((id) => !currentCollections.includes(id));
  const collectionsToLeave = currentCollections.filter((id) => !desiredCollections.includes(id));
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation RefreshSansotiDraft($product: ProductUpdateInput!) {
      productUpdate(product: $product) { product { id status templateSuffix } userErrors { field message } }
    }
  `, { product: {
    id: product.id, title: spec.title, descriptionHtml: description(spec), vendor: 'Eideris', productType: category.productType,
    status: 'DRAFT', templateSuffix: TEMPLATE_SUFFIX, tags: [...new Set([...category.tags, ...(spec.extraTags || []), ...(SELECTED_20_TAGS[spec.handle] || [])])],
    seo: { title: `${spec.title} | Eideris`, description: SELECTED_20_SEO[spec.handle] || spec.seo }, collectionsToJoin, collectionsToLeave,
  } });
  assertGraphQL(result);
  assertUserErrors(result.data.productUpdate.userErrors);
  const readyProduct = await waitForReadyMedia(shopDomain, accessToken, product.id, sourceImages.length);
  const mediaUrls = readyProduct.media.nodes.map((item) => item.image?.url).filter(Boolean);
  const fields = productMetafields(spec, sourceUrl, sourceDetails, mediaUrls.length ? mediaUrls : sourceImages);
  await setMetafields(shopDomain, accessToken, product.id, fields);
  await syncVariants(shopDomain, accessToken, product.id, spec, sourceDetails);
}

async function loadProduct(shopDomain, accessToken, id) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    query ImportProduct($id: ID!) {
      product(id: $id) {
        id options { name values }
        variants(first: 250) { nodes { id selectedOptions { name value } } }
        collections(first: 30) { nodes { id handle } }
        media(first: 50) { nodes { ... on MediaImage { id status image { url altText } } } }
      }
    }
  `, { id });
  assertGraphQL(result);
  return result.data.product;
}

async function waitForReadyMedia(shopDomain, accessToken, productId, expectedCount) {
  let product;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    product = await loadProduct(shopDomain, accessToken, productId);
    const images = product.media.nodes.filter((item) => item.image?.url);
    if (images.length === expectedCount && product.media.nodes.every((item) => item.status === 'READY')) return product;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  throw new Error(`Media did not become ready for ${productId}: expected ${expectedCount}, found ${product?.media.nodes.length || 0}`);
}

async function setMetafields(shopDomain, accessToken, productId, fields) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation SetImportedProductMetafields($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) { metafields { id key value } userErrors { field message code } }
    }
  `, { metafields: fields.map((item) => ({ ownerId: productId, ...item })) });
  assertGraphQL(result);
  assertUserErrors(result.data.metafieldsSet.userErrors);
}

function variantKey(values) {
  return values.join('\u0000');
}

function variantInput(spec, sourceVariant, mediaByFile) {
  const input = {
    optionValues: sourceVariant.values.map((name, index) => ({ optionName: sourceVariant.optionNames[index], name })),
    price: sourceVariant.price, compareAtPrice: sourceVariant.compareAtPrice, taxable: true, inventoryPolicy: INVENTORY_POLICY,
    inventoryItem: { sku: `EID-SAN-${spec.handle.slice(0, 24).toUpperCase()}-${String(sourceVariant.index + 1).padStart(3, '0')}`, tracked: true, requiresShipping: true },
  };
  const mediaId = sourceVariant.featuredImage ? mediaByFile.get(imageFileName(sourceVariant.featuredImage)) : null;
  if (mediaId) input.mediaId = mediaId;
  return input;
}

async function syncVariants(shopDomain, accessToken, productId, spec, sourceDetails) {
  const product = await loadProduct(shopDomain, accessToken, productId);
  const mediaByFile = new Map(product.media.nodes
    .filter((item) => item.image?.url)
    .map((item) => [imageFileName(item.image.url), item.id]));
  const desired = sourceDetails.variants.map((variant) => ({ ...variant, optionNames: sourceDetails.options.map((item) => item.name) }));
  const currentMap = new Map(product.variants.nodes.map((variant) => [variantKey(sourceDetails.options.map((option) => variant.selectedOptions.find((item) => item.name === option.name)?.value || '')), variant]));
  const updates = [];
  const creates = [];
  for (const sourceVariant of desired) {
    const existing = currentMap.get(variantKey(sourceVariant.values));
    const input = variantInput(spec, sourceVariant, mediaByFile);
    if (existing) updates.push({ id: existing.id, price: input.price, compareAtPrice: input.compareAtPrice, taxable: input.taxable, inventoryPolicy: input.inventoryPolicy, inventoryItem: input.inventoryItem, ...(input.mediaId ? { mediaId: input.mediaId } : {}) });
    else creates.push(input);
  }
  if (updates.length) {
    const result = await shopifyGraphQL(shopDomain, accessToken, `
      mutation UpdateImportedVariants($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
        productVariantsBulkUpdate(productId: $productId, variants: $variants) { productVariants { id } userErrors { field message } }
      }
    `, { productId, variants: updates });
    assertGraphQL(result);
    assertUserErrors(result.data.productVariantsBulkUpdate.userErrors);
  }
  if (creates.length) {
    const result = await shopifyGraphQL(shopDomain, accessToken, `
      mutation CreateImportedVariants($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
        productVariantsBulkCreate(productId: $productId, variants: $variants, strategy: DEFAULT) { productVariants { id } userErrors { field message } }
      }
    `, { productId, variants: creates });
    assertGraphQL(result);
    assertUserErrors(result.data.productVariantsBulkCreate.userErrors);
  }
  const desiredKeys = new Set(desired.map((item) => variantKey(item.values)));
  const unwanted = [...currentMap.entries()].filter(([key]) => !desiredKeys.has(key));
  if (unwanted.length) throw new Error(`Unexpected pre-existing variants on ${spec.title}; refusing to delete them: ${unwanted.map(([key]) => key).join(', ')}`);
}

function normalizeImageUrl(url) {
  if (!url) return '';
  return url.startsWith('//') ? `https:${url}` : url;
}

function imageFileName(url) {
  return decodeURIComponent(new URL(normalizeImageUrl(url)).pathname.split('/').pop());
}

function verify(state, records) {
  const productMap = new Map(state.products.map((item) => [item.handle, item]));
  const banned = /confirm|confirmation|awaiting|pending|unclear|not supplied|supplier|final cj|data-incomplete|must be checked|must be confirmed|needs confirmation|composition required|requires confirmation/i;
  for (const { spec, sourceUrl, sourceDetails } of records) {
    const product = productMap.get(spec.handle);
    if (!product) throw new Error(`Verification missing product: ${spec.handle}`);
    if (product.status !== 'DRAFT' || product.templateSuffix !== TEMPLATE_SUFFIX) throw new Error(`Status/template verification failed: ${spec.title}`);
    const category = CATEGORY_MAP[spec.collection];
    const actualCollections = product.collections.nodes.map((item) => item.handle).sort();
    const expectedCollections = category.collections.slice().sort();
    if (JSON.stringify(actualCollections) !== JSON.stringify(expectedCollections)) throw new Error(`Collection verification failed: ${spec.title}`);
    if (product.variants.nodes.length !== sourceDetails.variants.length) throw new Error(`Variant count verification failed: ${spec.title}`);
    if (product.variants.nodes.some((item) => item.inventoryQuantity !== 0 || item.inventoryPolicy !== INVENTORY_POLICY || !item.inventoryItem.tracked)) throw new Error(`Inventory policy verification failed: ${spec.title}`);
    const mediaUrls = product.media.nodes.map((item) => item.image?.url).filter(Boolean);
    const expectedMediaCount = recordSourceImageCount(records, spec.handle);
    if (mediaUrls.length !== expectedMediaCount || product.media.nodes.some((item) => item.status !== 'READY')) throw new Error(`Media verification failed: ${spec.title}`);
    const byKey = new Map(product.metafields.nodes.map((item) => [item.key, item]));
    if (byKey.get('source_product_url')?.value !== sourceUrl) throw new Error(`Source URL verification failed: ${spec.title}`);
    const requiredKeys = productMetafields(spec, sourceUrl, sourceDetails, product.media.nodes.map((item) => item.image?.url).filter(Boolean)).map((item) => item.key);
    for (const key of requiredKeys) if (!byKey.has(key)) throw new Error(`Missing metafield custom.${key}: ${spec.title}`);
    const descriptionImages = JSON.parse(byKey.get('home_living_description_images').value);
    if (descriptionImages.some((item) => !mediaUrls.some((url) => item.url.startsWith(url)))) throw new Error(`Description images are not copied Eideris media: ${spec.title}`);
    const searchable = [product.descriptionHtml, JSON.stringify(product.seo), JSON.stringify(product.tags), ...product.metafields.nodes.map((item) => item.value)].join('\n');
    if (banned.test(searchable)) throw new Error(`Ambiguous placeholder text detected: ${spec.title}`);
  }
}

function recordSourceImageCount(records, handle) {
  return records.find((item) => item.spec.handle === handle)?.sourceImages.length || 0;
}

function assertGraphQL(result) {
  if (result.errors?.length) throw new Error(JSON.stringify(result.errors));
}

function assertUserErrors(errors) {
  if (errors?.length) throw new Error(JSON.stringify(errors));
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
