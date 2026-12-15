// Clicking the toolbar icon opens the Review Skimmer page, or switches to it if it is already open.
chrome.action.onClicked.addListener(async () => {
  const url = chrome.runtime.getURL("app.html");
  const [open] = await chrome.runtime.getContexts({ contextTypes: ["TAB"], documentUrls: [url] });
  if (open && open.tabId > 0) {
    await chrome.tabs.update(open.tabId, { active: true });
    if (open.windowId > 0) await chrome.windows.update(open.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url });
  }
});
