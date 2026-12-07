const MENU_ID = 'search-image-on-cj';

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: MENU_ID,
    title: 'Search this image on CJ',
    contexts: ['image'],
  });
});

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId !== MENU_ID) return;
  const url = new URL(chrome.runtime.getURL('results.html'));
  if (info.srcUrl) url.searchParams.set('image', info.srcUrl);
  chrome.tabs.create({ url: url.href });
});

chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: chrome.runtime.getURL('results.html') });
});
