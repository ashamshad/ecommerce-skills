const API_URL = 'http://127.0.0.1:8787/v1/cj/image-search';
const form = document.getElementById('search-form');
const input = document.getElementById('image-url');
const button = document.getElementById('search-button');
const status = document.getElementById('status');
const results = document.getElementById('results');
const queryPanel = document.getElementById('query-panel');
const queryImage = document.getElementById('query-image');
const queryUrl = document.getElementById('query-url');

function publicImageUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function cjProductUrl(product) {
  const id = String(product.id || '');
  if (!/^[a-zA-Z0-9-]+$/.test(id)) return null;
  const slug = String(product.title || 'product').toLowerCase()
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 90) || 'product';
  return `https://cjdropshipping.com/product/${slug}-p-${id}.html`;
}

function setStatus(message, isError = false) {
  status.textContent = message;
  status.classList.toggle('error', isError);
}

function productCard(product) {
  const card = document.createElement('article');
  card.className = 'card';
  const image = document.createElement('img');
  image.className = 'card-image';
  image.alt = product.title || 'CJ product';
  image.loading = 'lazy';
  image.referrerPolicy = 'no-referrer';
  if (publicImageUrl(product.imageUrl)) image.src = product.imageUrl;
  card.append(image);

  const body = document.createElement('div');
  body.className = 'card-body';
  const title = document.createElement('h2');
  title.className = 'card-title';
  title.textContent = product.title || 'Untitled CJ product';
  body.append(title);
  const sku = document.createElement('p');
  sku.className = 'sku';
  sku.textContent = `SKU: ${product.sku || '—'}`;
  body.append(sku);
  if (product.indicativePriceRangeUsd) {
    const price = document.createElement('p');
    price.className = 'price';
    price.textContent = `CJ price range: US$${product.indicativePriceRangeUsd}`;
    body.append(price);
  }
  const href = cjProductUrl(product);
  if (href) {
    const link = document.createElement('a');
    link.className = 'open-link';
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = 'Open in CJ ↗';
    body.append(link);
  }
  card.append(body);
  return card;
}

async function search(imageUrl) {
  const validUrl = publicImageUrl(imageUrl);
  if (!validUrl) {
    setStatus('Use a public HTTPS image URL. Images embedded as blob: or data: links cannot be searched by CJ.', true);
    return;
  }
  input.value = validUrl;
  queryImage.src = validUrl;
  queryUrl.textContent = validUrl;
  queryPanel.hidden = false;
  results.replaceChildren();
  button.disabled = true;
  setStatus('Searching CJ for visually similar products…');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60000);
  try {
    const url = new URL(API_URL);
    url.searchParams.set('url', validUrl);
    const response = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || `CJ search failed (${response.status})`);
    const products = Array.isArray(payload.products) ? payload.products : [];
    if (!products.length) {
      setStatus('CJ found no visually similar products for this image. Try another product photo.');
      return;
    }
    results.replaceChildren(...products.map(productCard));
    setStatus(`${products.length} visually similar CJ products. Open any result to check its design, materials and variants.`);
  } catch (error) {
    const message = error.name === 'AbortError' ? 'CJ search timed out. Please try again.' :
      error instanceof TypeError ? 'Local CJ service is unavailable. Start it with npm run cj:api in ecommerce-skills.' :
      error.message;
    setStatus(message, true);
  } finally {
    clearTimeout(timeout);
    button.disabled = false;
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  search(input.value);
});

const startingImage = new URL(location.href).searchParams.get('image');
if (startingImage) search(startingImage);
