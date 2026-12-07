#!/usr/bin/env node

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getAccount, getCredentials } from '../../lib/config.js';
import { getShopifyAccessToken, shopifyGraphQL } from '../../lib/shopify.js';

const APPLY = process.argv.includes('--apply');
const TEMPLATE_SUFFIX = 'home-living';
const COMMON_TAGS = ['Home & Living', 'CJ Mapping Required'];
const PACKED_WITH_CARE = {
  label: 'Your order',
  title: 'Packed with Care',
  image: 'https://cdn.shopify.com/s/files/1/0962/8270/6249/files/eideris-packed-with-care-lifestyle.png?v=1791315382',
  image_alt: 'Woman carefully packing a cream home textile into an Eideris order box',
  items: [
    { icon: 'box', title: 'Protected packaging', text: 'Every product is carefully packed to help it arrive safely.' },
    { icon: 'clock', title: 'Track & trace', text: 'You will receive tracking details as soon as your order is on its way.' },
    { icon: 'check', title: 'Straightforward support', text: 'If something is not right, contact us and we will help resolve it.' },
  ],
};
const STYLE_QUALITY = [
  { title: 'Suits Every Interior', text: 'Timeless shapes that adapt to your space, not the other way around.', icon: 'https://cdn.shopify.com/s/files/1/0942/1032/6856/files/THOMLER_250_x_250_px_1.gif?v=1783113962' },
  { title: 'Quality, Made to Last', text: 'Tested and selected to stay beautiful for years.', icon: 'https://cdn.shopify.com/s/files/1/1060/5327/1890/files/shield_1.gif?v=1774002693' },
];
const SHIPPING = 'Delivery is free across your selected market, with no minimum order. Orders are normally dispatched within 1 to 3 days and tracking is provided once your parcel is on its way.';

const PRODUCTS = [
  {
    handle: 'boucle-cushion-cover',
    title: 'Bouclé Cushion Cover – 45 × 45 cm', type: 'Cushion Cover', collectionTitle: 'Cushion Covers',
    collections: ['home-living', 'home-textiles', 'cushion-covers'], tags: ['Home Textiles', 'Cushion Covers'],
    material: '100% polyester bouclé fabric', included: 'One 45 × 45 cm bouclé cushion cover. Cushion insert is not included.',
    intro: 'Add softness and depth to a sofa, armchair or bed with a tactile bouclé cushion cover in a versatile 45 × 45 cm size.',
    body: 'The looped surface brings warmth and texture to a room, while eleven colour options make it easy to create matching pairs or a tonal layered arrangement.',
    features: ['Tactile bouclé texture', 'Standard 45 × 45 cm size', 'Cover only – insert not included'],
    highlights: ['Tactile bouclé texture', 'Timeless solid-colour design', 'Soft polyester finish', 'Versatile 45 × 45 cm size'],
    specs: [['Product type', 'Cushion cover'], ['Dimensions', '45 × 45 cm'], ['Material', '100% polyester bouclé fabric'], ['Closure', 'Concealed zip'], ['What is included', 'One cushion cover; insert not included']],
    care: 'Machine wash at 30°C on a gentle cycle with similar colours. Do not bleach. Reshape while damp and line dry. Do not iron the bouclé surface.',
    benefits: [['Texture without visual clutter', 'The looped bouclé surface makes a room feel warmer while the single-colour finish keeps the look calm.'], ['Designed to layer', 'Pair matching covers for symmetry or combine tonal shades for an easy, collected arrangement.']],
    faqs: [['Does this include a cushion insert?', 'No. This product includes one cushion cover only; the inner cushion is not included.'], ['What size insert should I use?', 'Use a 45 × 45 cm insert for a relaxed finish or a 50 × 50 cm feather insert for a fuller look.'], ['What is the material?', 'The cover is made from 100% polyester bouclé fabric.'], ['How does it close?', 'A concealed zip keeps the cover secure and the edges neat.'], ['How should I wash it?', 'Machine wash at 30°C on a gentle cycle, reshape while damp and line dry.']],
    seo: 'Textured bouclé cushion cover in a versatile 45 × 45 cm size, available in eleven colours for sofas, chairs and beds.',
    imageAlt: 'Bouclé cushion cover with a soft looped texture',
  },
  {
    handle: 'chenille-sofa-cushion-cover-soft-solid-color-design-elegant-decoration-for-living-room-bedroom',
    title: 'Chenille Cushion Cover', type: 'Cushion Cover', collectionTitle: 'Cushion Covers',
    collections: ['home-living', 'home-textiles', 'cushion-covers'], tags: ['Home Textiles', 'Cushion Covers'],
    material: 'Chenille fabric', included: 'One chenille cushion cover. Cushion insert is not included.',
    intro: 'Layer warmth and texture into a sofa, armchair or bed with a soft chenille cushion cover in an understated solid-colour finish.',
    body: 'Choose from five sizes and seven versatile shades. A concealed zip keeps the finish neat, while the textured surface brings depth to both modern and classic interiors.',
    features: ['Soft chenille texture', 'Five versatile sizes', 'Concealed zip closure'],
    highlights: ['Soft chenille texture', 'Timeless solid-colour design', 'Five size options', 'Cover only – insert not included'],
    specs: [['Product type', 'Cushion cover'], ['Sizes', '30 × 50, 40 × 40, 45 × 45, 50 × 50 and 60 × 60 cm'], ['Material', 'Chenille fabric'], ['Closure', 'Concealed zip'], ['What is included', 'One cushion cover; insert not included']],
    care: 'Machine wash at 30°C on a gentle cycle with similar colours. Do not bleach. Reshape while damp and line dry. Iron on low heat if needed.',
    benefits: [['Easy to layer', 'Use matching pairs for a calm arrangement or combine tonal shades for a more collected look.'], ['Texture with a clean finish', 'The chenille surface adds softness while the solid-colour design keeps the room balanced.']],
    faqs: [['Does this include the cushion insert?', 'No. This product includes one cushion cover only; the inner cushion is not included.'], ['Which sizes are available?', 'The cover is available in 30 × 50, 40 × 40, 45 × 45, 50 × 50 and 60 × 60 cm.'], ['How does it close?', 'The cover uses a concealed zip for a neat finish.'], ['Where can I use it?', 'It is designed for sofas, armchairs and beds in living rooms or bedrooms.'], ['How should I wash it?', 'Machine wash at 30°C on a gentle cycle with similar colours. Reshape while damp and line dry.']],
    seo: 'Soft, textured chenille cushion cover in five sizes and seven colours. A versatile decorative layer for sofas, armchairs and beds.',
    optionRenames: { 'Größe': 'Size' },
    imageAlt: 'Chenille cushion cover with a textured solid-colour finish',
  },
  {
    handle: 'chic-woven-decorative-throw-blanket',
    title: 'Textured Woven Throw', type: 'Throw Blanket', collectionTitle: 'Throws & Blankets',
    collections: ['home-living', 'home-textiles', 'throws-blankets'], tags: ['Home Textiles', 'Throws & Blankets'],
    material: '100% polyester', included: 'One textured woven throw in the selected colour and size.',
    intro: 'Bring an inviting layer to a sofa, chair or bed with a woven throw defined by its tactile zigzag texture.',
    body: 'Available in two generous sizes and four rich colours, it works as both a comfortable extra layer and an easy way to add depth to a room.',
    features: ['Textured woven finish', 'Two generous sizes', 'Four versatile colours'],
    highlights: ['Distinctive zigzag texture', 'Soft decorative layer', 'Two size options', 'Designed for sofas and beds'],
    specs: [['Product type', 'Decorative throw'], ['Sizes', '127 × 172 cm and 130 × 230 cm'], ['Colours', 'Ginger, Grey, Dark Green and Red'], ['Construction', 'Woven'], ['Material', '100% polyester']],
    care: 'Machine wash at 30°C on a gentle cycle. Do not bleach. Tumble dry on low or line dry. Do not iron directly over the textured weave.',
    benefits: [['An instant layer of texture', 'The raised weave adds visual interest without relying on a busy printed pattern.'], ['Flexible styling', 'Drape it over a sofa or chair, or use it as a decorative layer at the end of a bed.']],
    faqs: [['Which sizes are available?', 'Choose from 127 × 172 cm or 130 × 230 cm.'], ['Which colours are available?', 'The throw is available in Ginger, Grey, Dark Green and Red.'], ['Can I use it on a bed?', 'Yes. It is suitable as a decorative layer on a bed as well as a sofa or armchair.'], ['Is it machine washable?', 'Yes. Machine wash at 30°C on a gentle cycle, then tumble dry on low or line dry.'], ['What is the fibre composition?', 'The throw is made from 100% polyester.']],
    seo: 'A textured woven throw for sofas, chairs and beds, available in two generous sizes and four rich colours.',
    imageAlt: 'Textured woven throw with a zigzag finish',
  },
  {
    handle: 'cotton-linen-tablecloth-with-a-daisy-pattern',
    title: 'Daisy Cotton-Linen Tablecloth', type: 'Tablecloth', collectionTitle: 'Table Linen',
    collections: ['home-living', 'kitchen-dining', 'table-linen'], tags: ['Kitchen & Dining', 'Table Linen'],
    material: 'Cotton-linen blend', included: 'One daisy-pattern tablecloth in the selected size.',
    intro: 'Set a relaxed, welcoming table with a cotton-linen blend tablecloth finished with a delicate daisy pattern.',
    body: 'The softly structured fabric and neutral ground make it suitable for everyday dining as well as informal gatherings, with six sizes for different tables and layouts.',
    features: ['Cotton-linen blend', 'Six practical sizes', 'Woven daisy detail'],
    highlights: ['Soft cotton-linen blend', 'Delicate daisy pattern', 'Six size options', 'For everyday or occasion tables'],
    specs: [['Product type', 'Tablecloth'], ['Material', 'Cotton-linen blend'], ['Pattern', 'White daisy'], ['Sizes', '60 × 60 to 140 × 200 cm'], ['What is included', 'One tablecloth']],
    care: 'Machine wash at 30°C on a gentle cycle with similar colours. Do not bleach. Line dry and iron on low to medium heat while slightly damp.',
    benefits: [['A softer table setting', 'The woven floral detail creates an inviting surface without overwhelming plates, glassware or serving pieces.'], ['Sized for different occasions', 'Six dimensions make it easier to choose a fit for side tables, square tables or larger dining tables.']],
    faqs: [['Which sizes are available?', 'The tablecloth ranges from 60 × 60 cm to 140 × 200 cm across six options.'], ['What is the material?', 'It is made from a soft, durable cotton-linen blend.'], ['What colour is it?', 'The design has a neutral white ground with a woven daisy pattern.'], ['Is it suitable for everyday dining?', 'Yes. The understated woven pattern works for everyday meals and relaxed gatherings.'], ['How should I wash it?', 'Machine wash at 30°C on a gentle cycle, line dry and iron on low to medium heat while slightly damp.']],
    seo: 'Cotton-linen blend tablecloth with a delicate white daisy pattern, available in six sizes for relaxed everyday dining.',
    imageAlt: 'Cotton-linen tablecloth with a white daisy pattern',
  },
  {
    handle: 'landlicher-wasserdichter-dekorativer-duschvorhang',
    title: 'Country Floral Shower Curtain', type: 'Shower Curtain', collectionTitle: 'Shower Curtains',
    collections: ['home-living', 'bathroom', 'shower-curtains'], tags: ['Bathroom', 'Shower Curtains'],
    material: '100% polyester', included: 'One decorative shower curtain. Hooks and shower liner are not included.',
    intro: 'Add a softer decorative note to the bathroom with a country-inspired floral shower curtain in an easy-drape polyester fabric.',
    body: 'Eight size options make it adaptable to different shower spaces. The printed design introduces colour and character while the water-resistant fabric supports everyday use.',
    features: ['Water-resistant fabric', 'Eight size options', 'Country floral design'],
    highlights: ['Decorative country print', 'Soft draping fabric', 'Eight size options', 'Machine-washable design'],
    specs: [['Product type', 'Shower curtain'], ['Material', '100% polyester'], ['Sizes', '90 × 180 to 200 × 230 cm'], ['Care', 'Cold machine wash; low tumble dry or line dry'], ['What is included', 'One shower curtain; hooks and shower liner not included']],
    care: 'Machine wash separately in cold water on a gentle cycle. Tumble dry on low or line dry. Use a cool iron on the reverse if needed. Do not bleach.',
    benefits: [['A decorative bathroom focal point', 'The country-inspired motif brings warmth and personality to an otherwise practical surface.'], ['A size for different spaces', 'Eight width and length combinations cover compact showers and wider bath enclosures.']],
    faqs: [['Which sizes are available?', 'Eight options are available, from 90 × 180 cm through to 200 × 230 cm.'], ['What is it made from?', 'It is made from 100% polyester.'], ['Is it machine washable?', 'Yes. Wash it separately in cold water on a gentle cycle, then tumble dry on low or line dry.'], ['Are hooks included?', 'No. The package contains one shower curtain; hooks and a shower liner are not included.'], ['Is the fabric waterproof?', 'The polyester fabric is water-resistant. Use it with a shower liner for the best protection against splashes.']],
    seo: 'Country-inspired floral shower curtain in water-resistant polyester, available in eight sizes for different bathroom layouts.',
    imageAlt: 'Country floral shower curtain in a softly draping fabric',
  },
  {
    handle: 'cozy-luxury-cotton-blanket-elegant-boho-jacquard-sofa-blanket-bedspread',
    title: 'Jacquard Cotton Throw', type: 'Throw Blanket', collectionTitle: 'Throws & Blankets',
    collections: ['home-living', 'home-textiles', 'throws-blankets'], tags: ['Home Textiles', 'Throws & Blankets'],
    material: '100% cotton', included: 'One jacquard cotton throw in the selected colour and size.',
    intro: 'Introduce warmth and pattern with a jacquard cotton throw designed to work across sofas, armchairs and beds.',
    body: 'Its woven geometric design gives the fabric a decorative finish, while three generous sizes let it work as a throw, sofa cover or light bedspread.',
    features: ['Woven jacquard texture', 'Three generous sizes', 'Cotton construction'],
    highlights: ['Decorative jacquard weave', 'Soft cotton feel', 'Three size options', 'For sofas, chairs and beds'],
    specs: [['Product type', 'Decorative throw or light bedspread'], ['Material', '100% cotton'], ['Sizes', '150 × 200, 200 × 230 and 230 × 250 cm'], ['Colours', 'Yellow and Orange'], ['Construction', 'Jacquard woven']],
    care: 'Machine wash at 30°C on a gentle cycle with similar colours. Do not bleach. Line dry or tumble dry on low. Iron on low heat if needed.',
    benefits: [['Pattern woven into the fabric', 'The jacquard construction gives the surface dimension and a more considered finish.'], ['More than a sofa throw', 'The larger sizes can also be used as a decorative bedspread or furniture cover.']],
    faqs: [['Which sizes are available?', 'Choose from 150 × 200, 200 × 230 or 230 × 250 cm.'], ['What is the material?', 'The throw is made from 100% cotton.'], ['Can it be used as a bedspread?', 'Yes. The larger dimensions are suitable as a decorative bed layer or light bedspread.'], ['Which colours are available?', 'It is available in Yellow and Orange.'], ['How should I wash it?', 'Machine wash at 30°C on a gentle cycle, then line dry or tumble dry on low.']],
    seo: 'Woven jacquard cotton throw in three generous sizes, designed for sofas, armchairs and decorative bed layering.',
    optionRenames: { 'Color': 'Colour' },
    imageAlt: 'Jacquard cotton throw with a woven geometric pattern',
  },
  {
    handle: 'geprgte-rutschfeste-badmatte-mit-memory-schaum-komfort-karnz',
    title: 'Memory Foam Bath Mat', type: 'Bath Mat', collectionTitle: 'Bath Mats',
    collections: ['home-living', 'bathroom', 'bath-mats'], tags: ['Bathroom', 'Bath Mats'],
    material: 'Memory foam with a non-slip backing', included: 'One memory foam bath mat in the selected colour and size.',
    intro: 'Step onto a cushioned surface after a bath or shower with an embossed memory foam mat designed for everyday bathroom comfort.',
    body: 'The padded centre feels soft underfoot, while the absorbent surface and non-slip backing help keep the area around the bath or shower more comfortable and practical.',
    features: ['Cushioned memory foam', 'Non-slip backing', 'Two bathroom-friendly sizes'],
    highlights: ['Soft memory foam centre', 'Absorbent surface', 'Non-slip backing', 'Two size options'],
    specs: [['Product type', 'Bath mat'], ['Material', 'Memory foam with non-slip backing'], ['Sizes', '40 × 60 and 50 × 80 cm'], ['Colours', 'Seven colour options'], ['Care', 'Cold gentle machine wash; air dry']],
    care: 'Machine wash cold on a gentle cycle with mild detergent. Do not bleach or tumble dry. Air dry flat before placing it back on a clean, dry floor.',
    benefits: [['Comfort where you need it', 'The memory foam centre adds cushioning when stepping out of the bath or shower.'], ['A calmer bathroom finish', 'The embossed texture and restrained colour choices integrate easily with different bathroom palettes.']],
    faqs: [['Which sizes are available?', 'Choose from 40 × 60 cm or 50 × 80 cm.'], ['Does it have a non-slip backing?', 'Yes. Always place the mat on a clean, dry floor so the backing can grip properly.'], ['Is it absorbent?', 'Yes. The soft upper surface absorbs splashes and moisture beside a bath or shower.'], ['Is it machine washable?', 'Yes. Machine wash cold on a gentle cycle and air dry flat.'], ['What is inside the mat?', 'The mat has a cushioned memory foam centre for softness and support underfoot.']],
    seo: 'Cushioned memory foam bath mat with an absorbent surface and non-slip backing, available in two sizes and seven colours.',
    imageAlt: 'Embossed memory foam bath mat with a cushioned surface',
  },
  {
    handle: 'lightweight-summer-throw-breathable-versatile-for-sofa-bed-travel',
    title: 'Lightweight Summer Throw', type: 'Throw Blanket', collectionTitle: 'Throws & Blankets',
    collections: ['home-living', 'home-textiles', 'throws-blankets'], tags: ['Home Textiles', 'Throws & Blankets'],
    material: '100% polyester', included: 'One lightweight throw in the selected colour and size.',
    intro: 'Keep a light extra layer close at hand with a breathable woven throw designed for warmer nights, relaxed sofas and travel.',
    body: 'The 100 g/m² polyester fabric is easy to carry and simple to care for, with three useful sizes and four understated colours finished with a contrasting border.',
    features: ['Lightweight 100 g/m² weave', 'Three generous sizes', 'Machine washable'],
    highlights: ['Lightweight woven layer', 'Soft 100% polyester', 'Three size options', 'Suitable for home or travel'],
    specs: [['Product type', 'Lightweight throw'], ['Material', '100% polyester'], ['Fabric weight', '100 g/m²'], ['Sizes', '150 × 200, 180 × 220 and 200 × 230 cm'], ['Care', '30°C gentle machine wash; low tumble dry or line dry']],
    care: 'Machine wash at 30°C on a gentle cycle with similar colours. Do not bleach. Tumble dry on low or line dry. Iron on low heat if needed.',
    benefits: [['Light without feeling bare', 'The fine woven layer adds comfort without the weight of a heavy winter blanket.'], ['Easy to move around the home', 'Use it on a sofa or bed, then fold it for a guest room, trip or outdoor evening.']],
    faqs: [['Which sizes are available?', 'Choose from 150 × 200, 180 × 220 or 200 × 230 cm.'], ['What is the fabric weight?', 'The woven fabric weighs 100 g/m², giving it a light and easy-to-fold feel.'], ['What is it made from?', 'The throw is made from 100% polyester.'], ['Is it suitable for travel?', 'Yes. Its lightweight construction makes it easy to fold and carry.'], ['How should I wash it?', 'Machine wash at 30°C on a gentle cycle, then tumble dry on low or line dry.']],
    seo: 'Lightweight woven summer throw in three generous sizes, made from easy-care polyester for sofas, beds and travel.',
    optionRenames: { 'Farbe': 'Colour' },
    optionValueRenames: { 'Grau': 'Grey', 'Tiefblau': 'Deep Blue', 'Kamel': 'Camel', 'Grün grün': 'Green' },
    imageAlt: 'Lightweight woven summer throw with a contrasting border',
  },
  {
    handle: 'luxe-quality-stripped-cotton-towel',
    title: 'Striped Cotton Towel', type: 'Towel', collectionTitle: 'Towels',
    collections: ['home-living', 'bathroom', 'towels'], tags: ['Bathroom', 'Towels'],
    material: '100% combed cotton', included: 'One striped cotton towel in the selected colour and size.',
    intro: 'Bring colour and classic pattern to the bathroom with a jacquard-woven striped towel made from soft combed cotton.',
    body: 'Choose a hand-towel or bath-towel size in one of four colours. The yarn-dyed construction is designed to keep the striped pattern clear through regular use and washing.',
    features: ['100% combed cotton', 'Hand and bath towel sizes', 'Jacquard-woven stripes'],
    highlights: ['Soft combed cotton', 'Absorbent woven finish', 'Two practical sizes', 'Four striped colourways'],
    specs: [['Product type', 'Hand or bath towel'], ['Material', '100% combed cotton'], ['Sizes', '35 × 76 and 70 × 140 cm'], ['Construction', 'Jacquard woven and yarn dyed'], ['What is included', 'One towel in the selected size and colour']],
    care: 'Machine wash at 40°C with similar colours before first use. Do not bleach. Tumble dry on low or line dry. Avoid fabric softener to preserve absorbency.',
    benefits: [['A practical choice of sizes', 'Select the smaller hand-towel format or the larger bath-towel format for your space.'], ['Colour woven to last', 'The yarn-dyed jacquard construction gives the striped pattern a clear, classic finish.']],
    faqs: [['Which sizes are available?', 'Choose from 35 × 76 cm for a hand towel or 70 × 140 cm for a bath towel.'], ['What is it made from?', 'It is made from 100% combed cotton.'], ['Is this a set?', 'No. Each variant contains one towel in the selected size and colour.'], ['Is it machine washable?', 'Yes. Machine wash at 40°C with similar colours, then tumble dry on low or line dry.'], ['How can I keep it absorbent?', 'Wash before first use and avoid fabric softener, which can coat the cotton fibres and reduce absorbency.']],
    seo: 'Jacquard-woven striped towel in soft combed cotton, available in hand and bath sizes across four colourways.',
    imageAlt: 'Striped combed-cotton towel with a jacquard-woven finish',
  },
  {
    handle: 'non-slip-quick-drying-bath-mat-ultra-absorbent-design',
    title: 'Quick-Dry Bath Mat', type: 'Bath Mat', collectionTitle: 'Bath Mats',
    collections: ['home-living', 'bathroom', 'bath-mats'], tags: ['Bathroom', 'Bath Mats'],
    material: 'Diatomaceous earth and natural fibres', included: 'One quick-dry bath mat in the selected colour and size.',
    intro: 'Keep the floor around a bath or shower feeling tidier with a low-profile mat designed to absorb moisture and dry quickly.',
    body: 'Its simple shape works across bathrooms and other damp areas, while two practical sizes and a broad colour range make it easy to coordinate with the room.',
    features: ['Quick-drying surface', 'Non-slip construction', 'Two practical sizes'],
    highlights: ['Fast moisture absorption', 'Quick-drying surface', 'Non-slip base', 'Two size options'],
    specs: [['Product type', 'Quick-dry bath mat'], ['Material', 'Diatomaceous earth and natural fibres'], ['Sizes', '40 × 60 and 60 × 90 cm'], ['Colours', 'Ten colour options'], ['Care', 'Wipe or rinse clean; air dry flat']],
    care: 'Wipe with a damp cloth for everyday cleaning or rinse with clean water. Do not machine wash, bleach or tumble dry. Air dry flat before reuse.',
    benefits: [['Designed for damp areas', 'The absorbent surface is intended to take up moisture and dry more quickly than a thick textile mat.'], ['A low-profile look', 'The simple rectangular form keeps the bathroom feeling uncluttered and is easy to position beside a bath or shower.']],
    faqs: [['Which sizes are available?', 'Choose from 40 × 60 cm or 60 × 90 cm.'], ['What is it made from?', 'The absorbent surface is made from diatomaceous earth and natural fibres.'], ['How should I clean it?', 'Wipe it with a damp cloth or rinse with clean water, then air dry it flat.'], ['Does it have a non-slip base?', 'Yes. Always use it on a clean, dry and suitable floor so the base can grip properly.'], ['How quickly does it dry?', 'The low-profile mineral-fibre surface releases moisture quickly when left flat in a ventilated area.']],
    optionValueLinkedRenames: { 'Bull': { name: 'Brown', linkedMetafieldValue: 'gid://shopify/Metaobject/388179198281' } },
    seo: 'Low-profile quick-dry bath mat with an absorbent surface and non-slip construction, available in two practical sizes.',
    optionRenames: { 'Color': 'Colour' },
    imageAlt: 'Low-profile quick-dry bath mat with an absorbent surface',
  },
  {
    handle: 'plush-cushion-cover-with-nub-texture-ultra-soft-for-sofa-bed',
    title: 'Textured Plush Cushion Cover', type: 'Cushion Cover', collectionTitle: 'Cushion Covers',
    collections: ['home-living', 'home-textiles', 'cushion-covers'], tags: ['Home Textiles', 'Cushion Covers'],
    material: '100% polyester plush fabric', included: 'One textured plush cushion cover. Cushion insert is not included.',
    intro: 'Add a soft, tactile accent to a sofa, armchair or bed with a plush cushion cover finished in a raised nub texture.',
    body: 'Three useful sizes and eleven colour options make it easy to build matching pairs or combine complementary shades for a more layered arrangement.',
    features: ['Soft plush texture', 'Three versatile sizes', 'Eleven colour options'],
    highlights: ['Raised nub texture', 'Soft velvet-touch finish', 'Three size options', 'Cover only – insert not included'],
    specs: [['Product type', 'Cushion cover'], ['Sizes', '30 × 50, 45 × 45 and 50 × 50 cm'], ['Material', '100% polyester plush fabric'], ['Colours', 'Eleven colour options'], ['What is included', 'One cushion cover; insert not included']],
    care: 'Machine wash at 30°C on a gentle cycle with similar colours. Do not bleach. Reshape while damp and line dry. Do not iron the plush surface.',
    benefits: [['Softness you can see', 'The raised surface creates a cosy look as well as a tactile finish.'], ['Simple to coordinate', 'Choose a matching pair or layer complementary colours across a sofa, chair or bed.']],
    faqs: [['Does this include a cushion insert?', 'No. This listing is for one cushion cover only.'], ['Which sizes are available?', 'Choose from 30 × 50, 45 × 45 or 50 × 50 cm.'], ['How many colours are available?', 'The cover is available in eleven colours.'], ['What is the fabric composition?', 'The cover is made from 100% polyester plush fabric with a soft velvet-touch finish.'], ['How should I wash it?', 'Machine wash at 30°C on a gentle cycle, reshape while damp and line dry.']],
    seo: 'Soft plush cushion cover with a raised nub texture, available in three sizes and eleven colours for sofas, chairs and beds.',
    imageAlt: 'Plush cushion cover with a raised textured finish',
  },
];

function richText(text) {
  return JSON.stringify({ type: 'root', children: [{ type: 'paragraph', children: [{ type: 'text', value: text }] }] });
}

function jsonPairs(pairs, firstKey, secondKey) {
  return JSON.stringify(pairs.map(([first, second]) => ({ [firstKey]: first, [secondKey]: second })));
}

function description(product) {
  return `<p>${product.intro}</p><h2>Why Choose the ${product.title}?</h2><p>${product.body}</p>`;
}

function metafields(product, media) {
  const descriptionMedia = media.length > 2 ? [media[1], media[2]] : media.slice(0, 2);
  return [
    ['pdp_profile', 'single_line_text_field', 'home-living'],
    ['product_features_one', 'single_line_text_field', product.features[0]],
    ['product_features_two', 'single_line_text_field', product.features[1]],
    ['product_features_three', 'single_line_text_field', product.features[2]],
    ['short_title', 'single_line_text_field', product.title],
    ['collection_title', 'single_line_text_field', product.collectionTitle],
    ['material', 'single_line_text_field', product.material],
    ['why_you_ll_love_it', 'rich_text_field', richText(product.intro)],
    ['what_s_included', 'rich_text_field', richText(product.included)],
    ['care', 'rich_text_field', richText(product.care)],
    ['home_living_highlights', 'json', JSON.stringify(product.highlights.map((title) => ({ title })))],
    ['home_living_specifications', 'json', jsonPairs(product.specs, 'label', 'value')],
    ['home_living_details', 'json', JSON.stringify([
      { title: 'Care', text: product.care },
      { title: 'What’s included', text: product.included },
      { title: 'Shipping & returns', text: SHIPPING },
    ])],
    ['home_living_benefits', 'json', jsonPairs(product.benefits, 'title', 'text')],
    ['product_faqs', 'json', jsonPairs(product.faqs, 'question', 'answer')],
    ['home_living_style_quality', 'json', JSON.stringify(STYLE_QUALITY)],
    ['home_living_description_images', 'json', JSON.stringify(descriptionMedia.map((item, index) => ({
      url: `${item.image.url}${item.image.url.includes('?') ? '&' : '?'}width=800`,
      alt: `${product.imageAlt}${index ? ' – detail' : ''}`,
    })))],
    ['home_living_packed_with_care', 'json', JSON.stringify(PACKED_WITH_CARE)],
  ].map(([key, type, value]) => ({ namespace: 'custom', key, type, value }));
}

async function main() {
  const account = getAccount('eiderisofficial', 'shopify');
  const credentials = getCredentials('shopify', 'eiderisofficial');
  const token = await getShopifyAccessToken(account.shopDomain, credentials.clientId, credentials.clientSecret);
  const state = await loadState(account.shopDomain, token.accessToken);
  validateState(state);
  const productMap = new Map(state.products.map((item) => [item.handle, item]));
  const collectionMap = new Map(state.collections.map((item) => [item.handle, item]));
  const summary = PRODUCTS.map((spec) => {
    const current = productMap.get(spec.handle);
    return {
      handle: spec.handle,
      title: `${current.title} → ${spec.title}`,
      template: `${current.templateSuffix || '(default)'} → ${TEMPLATE_SUFFIX}`,
      collections: spec.collections,
      tags: [...COMMON_TAGS, ...spec.tags],
      metafields: 18,
    };
  });
  console.log(JSON.stringify({ mode: APPLY ? 'APPLY' : 'DRY RUN', products: summary, excludedDrafts: state.products.filter((item) => !PRODUCTS.some((spec) => spec.handle === item.handle) && item.handle !== 'boucle-cushion-cover').map((item) => item.title) }, null, 2));
  if (!APPLY) return;

  const backupDir = backup(state, summary);
  console.log(`Backup: ${backupDir}`);

  for (const spec of PRODUCTS) {
    const current = productMap.get(spec.handle);
    const desiredCollections = spec.collections.map((handle) => collectionMap.get(handle).id);
    const currentCollections = current.collections.nodes.map((item) => item.id);
    const collectionsToJoin = desiredCollections.filter((id) => !currentCollections.includes(id));
    const collectionsToLeave = currentCollections.filter((id) => !desiredCollections.includes(id));
    await updateProduct(account.shopDomain, token.accessToken, current, spec, collectionsToJoin, collectionsToLeave);
    await setMetafields(account.shopDomain, token.accessToken, current.id, metafields(spec, current.media.nodes));
    await updateOptions(account.shopDomain, token.accessToken, current, spec);
    await updateImageAltText(account.shopDomain, token.accessToken, current.media.nodes, spec.imageAlt);
    console.log(`Updated: ${spec.title}`);
  }

  const after = await loadState(account.shopDomain, token.accessToken);
  verify(after);
  writeFileSync(path.join(backupDir, 'after-state.json'), JSON.stringify(after, null, 2));
  console.log('Verified: 11/11 products remain Draft with the Home & Living template, exact collections, clean tags, normalized product data and complete PDP metafields.');
}

async function loadState(shopDomain, accessToken) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    query HomeLivingDraftState {
      products(first: 100, query: "status:draft", sortKey: TITLE) {
        nodes {
          id title handle status templateSuffix vendor productType tags descriptionHtml seo { title description }
          options { id name linkedMetafield { namespace key } optionValues { id name linkedMetafieldValue } }
          variants(first: 100) { nodes { id title sku price compareAtPrice inventoryPolicy inventoryQuantity selectedOptions { name value } } }
          collections(first: 30) { nodes { id title handle } }
          media(first: 50) { nodes { ... on MediaImage { id image { url altText } } } }
          metafields(first: 100, namespace: "custom") { nodes { id namespace key type value } }
        }
      }
      collections(first: 100) { nodes { id title handle } }
    }
  `, {});
  assertGraphQL(result);
  return { products: result.data.products.nodes, collections: result.data.collections.nodes };
}

function validateState(state) {
  const products = new Map(state.products.map((item) => [item.handle, item]));
  const collections = new Set(state.collections.map((item) => item.handle));
  const missingProducts = PRODUCTS.filter((item) => !products.has(item.handle)).map((item) => item.handle);
  const missingCollections = [...new Set(PRODUCTS.flatMap((item) => item.collections))].filter((handle) => !collections.has(handle));
  if (missingProducts.length) throw new Error(`Missing Draft products: ${missingProducts.join(', ')}`);
  if (missingCollections.length) throw new Error(`Missing collections: ${missingCollections.join(', ')}`);
  for (const spec of PRODUCTS) {
    const product = products.get(spec.handle);
    if (product.status !== 'DRAFT') throw new Error(`${product.title} is no longer Draft.`);
    if (!product.media.nodes.length) throw new Error(`${product.title} has no product images.`);
  }
}

function backup(state, summary) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const directory = path.join(path.dirname(fileURLToPath(import.meta.url)), 'backups', `home-living-draft-cleanup-${stamp}`);
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, 'before-state.json'), JSON.stringify(state, null, 2));
  writeFileSync(path.join(directory, 'plan.json'), JSON.stringify(summary, null, 2));
  return directory;
}

async function updateProduct(shopDomain, accessToken, current, spec, collectionsToJoin, collectionsToLeave) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation UpdateHomeLivingDraft($product: ProductUpdateInput!) {
      productUpdate(product: $product) {
        product { id title handle status templateSuffix productType tags }
        userErrors { field message }
      }
    }
  `, { product: {
    id: current.id,
    title: spec.title,
    descriptionHtml: description(spec),
    productType: spec.type,
    vendor: 'Eideris',
    tags: [...COMMON_TAGS, ...spec.tags],
    templateSuffix: TEMPLATE_SUFFIX,
    status: 'DRAFT',
    seo: { title: `${spec.title} | Eideris`, description: spec.seo },
    collectionsToJoin,
    collectionsToLeave,
  } });
  assertGraphQL(result);
  assertUserErrors(result.data.productUpdate.userErrors);
}

async function setMetafields(shopDomain, accessToken, productId, fields) {
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation SetHomeLivingMetafields($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        metafields { id namespace key type value }
        userErrors { field message code }
      }
    }
  `, { metafields: fields.map((item) => ({ ownerId: productId, ...item })) });
  assertGraphQL(result);
  assertUserErrors(result.data.metafieldsSet.userErrors);
}

async function updateOptions(shopDomain, accessToken, current, spec) {
  for (const option of current.options) {
    const newName = spec.optionRenames?.[option.name];
    const valueUpdates = option.optionValues
      .filter((value) => spec.optionValueRenames?.[value.name] || spec.optionValueLinkedRenames?.[value.name])
      .map((value) => {
        const linked = spec.optionValueLinkedRenames?.[value.name];
        return linked ? { id: value.id, linkedMetafieldValue: linked.linkedMetafieldValue } : { id: value.id, name: spec.optionValueRenames[value.name] };
      });
    if (!newName && !valueUpdates.length) continue;
    const result = await shopifyGraphQL(shopDomain, accessToken, `
      mutation UpdateProductOption($productId: ID!, $option: OptionUpdateInput!, $values: [OptionValueUpdateInput!]) {
        productOptionUpdate(productId: $productId, option: $option, optionValuesToUpdate: $values) {
          product { id options { id name optionValues { id name } } }
          userErrors { field message code }
        }
      }
    `, { productId: current.id, option: { id: option.id, ...(newName ? { name: newName } : {}) }, values: valueUpdates });
    assertGraphQL(result);
    assertUserErrors(result.data.productOptionUpdate.userErrors);
  }
}

async function updateImageAltText(shopDomain, accessToken, media, alt) {
  const files = media.map((item, index) => ({ id: item.id, alt: `${alt}${index ? ` – view ${index + 1}` : ''}` }));
  const result = await shopifyGraphQL(shopDomain, accessToken, `
    mutation UpdateProductImageAltText($files: [FileUpdateInput!]!) {
      fileUpdate(files: $files) {
        files { id alt }
        userErrors { field message code }
      }
    }
  `, { files });
  assertGraphQL(result);
  assertUserErrors(result.data.fileUpdate.userErrors);
}

function verify(state) {
  const productMap = new Map(state.products.map((item) => [item.handle, item]));
  for (const spec of PRODUCTS) {
    const product = productMap.get(spec.handle);
    if (!product) throw new Error(`Verification missing product: ${spec.handle}`);
    if (product.status !== 'DRAFT' || product.templateSuffix !== TEMPLATE_SUFFIX) throw new Error(`Status/template verification failed: ${spec.title}`);
    if (product.title !== spec.title || product.productType !== spec.type || product.vendor !== 'Eideris') throw new Error(`Core data verification failed: ${spec.title}`);
    const expectedCollections = spec.collections.slice().sort();
    const actualCollections = product.collections.nodes.map((item) => item.handle).sort();
    if (JSON.stringify(actualCollections) !== JSON.stringify(expectedCollections)) throw new Error(`Collection verification failed for ${spec.title}: ${JSON.stringify(actualCollections)}`);
    const expectedTags = [...COMMON_TAGS, ...spec.tags].slice().sort();
    const actualTags = product.tags.slice().sort();
    if (JSON.stringify(actualTags) !== JSON.stringify(expectedTags)) throw new Error(`Tag verification failed: ${spec.title}`);
    const byKey = new Map(product.metafields.nodes.map((item) => [item.key, item]));
    for (const field of metafields(spec, product.media.nodes)) {
      if (byKey.get(field.key)?.value !== field.value) throw new Error(`Metafield verification failed: ${spec.title} custom.${field.key}`);
    }
    for (const [oldName, newName] of Object.entries(spec.optionRenames || {})) {
      if (!product.options.some((item) => item.name === newName) || product.options.some((item) => item.name === oldName)) throw new Error(`Option name verification failed: ${spec.title}`);
    }
    for (const [oldValue, newValue] of Object.entries(spec.optionValueRenames || {})) {
      const values = product.options.flatMap((item) => item.optionValues.map((value) => value.name));
      if (!values.includes(newValue) || values.includes(oldValue)) throw new Error(`Option value verification failed: ${spec.title}`);
    }
    for (const [oldValue, update] of Object.entries(spec.optionValueLinkedRenames || {})) {
      const values = product.options.flatMap((item) => item.optionValues.map((value) => value.name));
      if (!values.includes(update.name) || values.includes(oldValue)) throw new Error(`Linked option value verification failed: ${spec.title}`);
    }
    if (product.media.nodes.some((item) => !item.image.altText?.startsWith(spec.imageAlt))) throw new Error(`Image alt verification failed: ${spec.title}`);
  }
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
