// lib/useNetInfo.ts
// Safe wrapper around @react-native-community/netinfo with unmount & reachability guards.

import { useState, useEffect } from "react";
import NetInfo, { type NetInfoState } from "@react-native-community/netinfo";

function resolveConnected(state: NetInfoState): boolean {
  if (state.isConnected === false) return false;
  if (state.isInternetReachable === false) return false;
  return true;
}

export function useNetInfo(): { isConnected: boolean } {
  const [isConnected, setIsConnected] = useState(true);

  useEffect(() => {
    let isMounted = true;

    NetInfo.fetch()
      .then((state) => {
        if (isMounted) setIsConnected(resolveConnected(state));
      })
      .catch(() => {
        if (isMounted) setIsConnected(true);
      });

    const unsubscribe = NetInfo.addEventListener((state) => {
      if (isMounted) setIsConnected(resolveConnected(state));
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, []);

  return { isConnected };
}
