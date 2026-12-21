import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'GeoLens',
    description:
      'Audit how readable a page is to AI crawlers and generate a fix prompt for your coding agent.',
    permissions: ['activeTab', 'scripting', 'sidePanel', 'storage'],
    host_permissions: ['https://generativelanguage.googleapis.com/*'],
    action: { default_title: 'Audit with GeoLens' },
  },
});
