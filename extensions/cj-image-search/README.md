# Search image on CJ — Chrome extension

This local Chrome extension sends a public product image URL to the repository's CJ research service. It shows visually similar CJ product cards with links to inspect them on CJ. It does not assert that any result is the exact same product.

## Run locally

1. From `ecommerce-skills`, run `npm run cj:api`. The existing `.env` must contain `CJ_API_KEY`.
2. In Chrome, open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select `ecommerce-skills/extensions/cj-image-search`.
3. Right-click a product image and choose **Search this image on CJ**. The toolbar button also opens a page where you can paste a public HTTPS image URL.

For a first check, open the [Santo sweatshirt page](https://santo.clothing/products/graphic-letter-sweatshirt-crew-neck-long-sleeve-pullover?variant=46751406489857) in Chrome and right-click its main product photo. The corresponding DRENN photo used for the API test is `https://cdn.shopify.com/s/files/1/1062/5266/5169/files/1_e9c5618c-b4bf-4dff-825a-c39373a789fb.jpg?v=1786730415`; it can also be pasted into the extension.

The CJ key stays in the local service; it is not packaged with the extension. The service must remain running while you search. The extension needs only the `contextMenus` permission and access to `http://127.0.0.1:8787`.

CJ's API accepts a public HTTPS image URL. Images that use `blob:` or `data:` URLs, or images inaccessible to CJ's servers, need another public image URL. Results are visual candidates; compare product photos, materials, sizes and shipping before selecting one.

On 6 November 2026, the current key returned ten results for two images of the [Graphic Letter Sweatshirt](https://santo.clothing/products/graphic-letter-sweatshirt-crew-neck-long-sleeve-pullover) also listed in DRENN. The results were related streetwear pieces, not an exact match. A CJ-hosted cutting-board image returned its own listing first, confirming the API and key work.
