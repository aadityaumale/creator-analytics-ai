// Runs in the background. When the toolbar icon is clicked,
// open the dashboard in a new tab.
chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html") });
});
