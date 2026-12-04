import React, { useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { configureSync } from './sync/syncService';
import { useStore } from './state/createStore';
import { appStore } from './state/appStore';
import { loadCosts } from './state/costStore';
import { loadSettings, settingsStore } from './state/settingsStore';
import { initWatchController } from './state/watchController';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { NavigationProvider, useNav } from './ui/navigation';
import { CarScreen } from './ui/screens/CarScreen';
import { GraderScreen } from './ui/screens/GraderScreen';
import { HistoryScreen } from './ui/screens/HistoryScreen';
import { OfferDetailScreen } from './ui/screens/OfferDetailScreen';
import { OnboardingScreen } from './ui/screens/OnboardingScreen';
import { PermissionScreen } from './ui/screens/PermissionScreen';
import { SettingsScreen } from './ui/screens/SettingsScreen';
import { WatchScreen } from './ui/screens/WatchScreen';
import { ZonesScreen } from './ui/screens/ZonesScreen';
import { TabBar } from './ui/TabBar';
import { color } from './ui/ds';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function App() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        await loadSettings();
      } catch {
        /* defaults stay in place */
      }
      try {
        await loadCosts(); // vc14: nothing logged → the fixed default rate, as before
      } catch {
        /* empty cost book */
      }
      initWatchController();
      configureSync(); // no-op (no timers, no requests) while sync is off
      setReady(true);
      SplashScreen.hideAsync().catch(() => undefined);
    })();
  }, []);

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <View style={{ flex: 1, backgroundColor: color.canvas }}>
        <ErrorBoundary>{ready ? <NavigationProvider><Root /></NavigationProvider> : null}</ErrorBoundary>
      </View>
    </SafeAreaProvider>
  );
}

function Root() {
  const nav = useNav();
  const onboardingDone = useStore(settingsStore, (s) => s.onboardingDone);
  // Re-render on status changes so pushed screens reflect live state.
  useStore(appStore, (s) => s.watchStatus);

  if (!onboardingDone) return <OnboardingScreen />;

  const top = nav.stack[nav.stack.length - 1];
  switch (top.name) {
    case 'offer':
      return <OfferDetailScreen id={top.id} />;
    case 'zones':
      return <ZonesScreen />;
    case 'grader':
      return <GraderScreen />;
    case 'permission':
      return <PermissionScreen kind={top.kind} reason={top.reason} />;
    case 'tabs':
    default:
      return (
        <View style={{ flex: 1 }}>
          {/* vc15: each tab screen owns its <Page> (scroll + large header). */}
          {nav.tab === 'watch' ? (
            <WatchScreen />
          ) : nav.tab === 'history' ? (
            <HistoryScreen />
          ) : nav.tab === 'car' ? (
            <CarScreen />
          ) : (
            <SettingsScreen />
          )}
          <TabBar />
        </View>
      );
  }
}

