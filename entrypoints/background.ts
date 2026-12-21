import { defineBackground } from 'wxt/utils/define-background';
import { browser } from 'wxt/browser';

export default defineBackground(() => {
  // Must stay false: opening the panel automatically does not grant activeTab.
  void browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
  browser.action.onClicked.addListener((tab) => {
    // No await before open(): it needs the user gesture.
    if (tab.windowId !== undefined) void browser.sidePanel.open({ windowId: tab.windowId });
  });
});
