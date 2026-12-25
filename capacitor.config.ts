import type { CapacitorConfig } from '@capacitor/cli';

// The appId is permanent once the app is published on Google Play.
const config: CapacitorConfig = {
  appId: 'com.eloviada.tchova',
  appName: 'Tchova',
  webDir: 'dist',
  backgroundColor: '#ffffff',
  android: {
    backgroundColor: '#ffffff',
  },
  plugins: {
    PushNotifications: { presentationOptions: ['badge', 'sound', 'alert'] },
  },
  // For live reload during development, temporarily add:
  // server: { url: 'http://<your-lan-ip>:5173', cleartext: true },
};

export default config;
