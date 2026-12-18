// components/ErrorBoundary.tsx
// Root React error boundary so uncaught render exceptions show a recovery screen instead of blank black.

import React from "react";
import { View } from "react-native";
import { StateView } from "./StateView";

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("[ErrorBoundary] Uncaught error:", error, info.componentStack);
  }

  handleReload = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (this.state.hasError) {
      return (
        <View className="flex-1 bg-black items-center justify-center px-6">
          <StateView
            card
            icon="alert-circle"
            tone="error"
            title="Something went wrong"
            description="Your logged meals are safe. Reloading usually fixes this."
            primaryLabel="Reload app"
            onPrimary={this.handleReload}
          />
        </View>
      );
    }

    return this.props.children;
  }
}
