# Magnetic levitation pen — premium gallery concepts

Source listing: https://www.tooshinyforya.com/products/magnetic-levitation-silver-gold-multi-functional-office-signature-pen

Created 2026-11-20 with the built-in image generation model, using the listing's original images as product references. `refs/` contains the downloaded original gallery images. `concepts/` contains full PNG outputs. `final/` contains 1254 × 1254 JPEGs at quality 88 for store review and upload.

## Prompt set and files

1. `final/01-black-hero.jpg` — Black pen and orbital base in their characteristic diagonal pose; warm charcoal stone surface and charcoal gradient; softbox edge highlights; full product visible; preserve tapered pen and ring geometry; no text, props, glow or extra parts.
2. `final/02-gold-hero.jpg` — Gold variant with the same framing, surface and lighting as the black hero; preserve the gold pen/base reference and avoid blending other finishes.
3. `final/03-silver-hero.jpg` — Silver variant with the same framing, surface and lighting as the black hero; preserve the silver pen/base reference and avoid blending other finishes.
4. `final/04-desk-scene.jpg` — Black pen on a dark walnut desk in a quiet private office, cream leather notebook secondary and out of focus; natural window light; accurate product geometry.
5. `final/05-base-detail.jpg` — Close-up of the black orbital base and pointed pen end at the central contact point; crisp metal edges; no invented levitation gap or mechanical parts.
6. `final/06-all-finishes.jpg` — Black, gold and silver versions together on neutral stone, each in its own matching base; same size and fully visible.
7. `final/07-measurements.jpg` — A matching black product photograph with space for a premium specification panel. The photo was generated with the built-in image model; `render-measurements.swift` adds exact typography and rules. The figures follow the current supplier image: pen length 150 mm, pen diameter 12 mm, base diameter 77 mm, base height 45 mm, approximate weight 480 g.

All prompts requested photorealistic, text-free product photography and prohibited added logos, engravings, packaging, hands, extra pens, glowing effects and watermarks. Reference images used: `refs/01.png` and `refs/08.webp` for black; `refs/09.webp` for gold; `refs/10.webp` for silver; `refs/05.webp` for the contact-point detail. Later shots also referenced the generated black hero to keep lighting and geometry consistent.

## Published listing sequence

Black hero → all finishes → desk scene → base detail → measurements → gold hero → silver hero. Each colour variant is mapped to its matching hero image. The new measurement card replaces the low-resolution supplier graphic.

Published to the live Shopify listing on 2026-11-20. The Black, Gold and Silver variants each use their matching hero image. The public product JSON was checked after publishing: seven images appear in the sequence above, and each variant's featured image matches its colour. The previous gallery and variant mapping are saved in `shopify-backup-2026-11-20.json`; original image files remain in `refs/` and Shopify Files. `shopify-update-state.json` records the new media IDs and verification time.

## Review before publishing

Compare each generated image with a physical unit or trusted manufacturer photo, especially the ring count, central contact point, barrel profile, finish, proportions and any seams. The source photos are low resolution, so generated images may smooth or alter small details. The measurements were carried over from the original supplier graphic and have not been independently checked against a physical unit.
