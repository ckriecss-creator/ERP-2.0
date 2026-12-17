const serverUrl = process.env.CAPACITOR_SERVER_URL?.trim();

const config = {
  appId: 'com.cistek.erp',
  appName: "CISTek's ERP",
  webDir: 'dist',
  bundledWebRuntime: false,
  android: {
    allowMixedContent: true,
  },
  plugins: {
    LocalNotifications: {
      smallIcon: 'ic_stat_icon_config_sample',
      iconColor: '#2563eb',
    },
  },
  ...(serverUrl
    ? {
        server: {
          url: serverUrl,
          cleartext: serverUrl.startsWith('http://'),
        },
      }
    : {
        server: {
          androidScheme: 'https',
        },
      }),
};

export default config;
