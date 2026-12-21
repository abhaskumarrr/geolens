import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'GeoLens',
    permissions: ['activeTab', 'scripting', 'sidePanel', 'storage'],
    host_permissions: ['https://generativelanguage.googleapis.com/*'],
    action: { default_title: 'Audit with GeoLens' },
  },
});
