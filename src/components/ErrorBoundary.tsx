import React from 'react';
import { CampusNetworkErrorCard } from './PortalStatusOverlays';
import { isFirestoreAssertionError, recoverFromFirestoreAssertion } from '../lib/firebase';
import { isDynamicImportError, triggerSafeChunkReload } from '../lib/lazyWithRetry';

interface State {
  hasError: boolean;
  message: string;
  errorKind: 'GENERIC' | 'CHUNK' | 'FIRESTORE_ASSERT';
}

function classifyError(error: Error): Pick<State, 'message' | 'errorKind'> {
  if (isDynamicImportError(error)) {
    return {
      errorKind: 'CHUNK',
      message: 'A newer version of this module is available. Reload to continue.',
    };
  }
  if (isFirestoreAssertionError(error)) {
    return {
      errorKind: 'FIRESTORE_ASSERT',
      message: 'Live database sync needs a quick reset to reconnect cleanly.',
    };
  }
  return {
    errorKind: 'GENERIC',
    message: error.message || 'An unexpected application error occurred.',
  };
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '', errorKind: 'GENERIC' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      ...classifyError(error),
    };
  }

  componentDidCatch(error: Error) {
    if (isDynamicImportError(error)) {
      triggerSafeChunkReload();
      return;
    }
    if (isFirestoreAssertionError(error)) {
      recoverFromFirestoreAssertion(error);
    }
  }

  render() {
    if (this.state.hasError) {
      const code =
        this.state.errorKind === 'CHUNK'
          ? 'MODULE_UPDATE_REQ'
          : this.state.errorKind === 'FIRESTORE_ASSERT'
            ? 'SYNC_RESET_REQ'
            : 'APP_RUNTIME_ERR';
      const title =
        this.state.errorKind === 'CHUNK'
          ? 'Module Update Available'
          : this.state.errorKind === 'FIRESTORE_ASSERT'
            ? 'Live Sync Reconnecting'
            : 'Application Attention Required';
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#f8fafc] p-6 dark:bg-[#0b1220]">
          <CampusNetworkErrorCard
            title={title}
            message={this.state.message}
            code={code}
            source="Root Portal Shell"
            onRetry={() => {
              if (this.state.errorKind === 'CHUNK') {
                if (!triggerSafeChunkReload()) window.location.reload();
                return;
              }
              this.setState({ hasError: false, message: '', errorKind: 'GENERIC' });
            }}
            onReload={() => window.location.reload()}
          />
        </div>
      );
    }

    return this.props.children;
  }
}

interface ModuleBoundaryProps {
  moduleName: string;
  onReset?: () => void;
  children: React.ReactNode;
}

export class ModuleErrorBoundary extends React.Component<ModuleBoundaryProps, State> {
  constructor(props: ModuleBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '', errorKind: 'GENERIC' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      ...classifyError(error),
    };
  }

  componentDidCatch(error: Error) {
    if (isDynamicImportError(error)) {
      triggerSafeChunkReload();
      return;
    }
    if (isFirestoreAssertionError(error)) {
      recoverFromFirestoreAssertion(error);
    }
  }

  componentDidUpdate(prevProps: ModuleBoundaryProps) {
    if (prevProps.moduleName !== this.props.moduleName && this.state.hasError) {
      this.setState({ hasError: false, message: '', errorKind: 'GENERIC' });
    }
  }

  render() {
    if (this.state.hasError) {
      const code =
        this.state.errorKind === 'CHUNK'
          ? 'MODULE_UPDATE_REQ'
          : this.state.errorKind === 'FIRESTORE_ASSERT'
            ? 'SYNC_RESET_REQ'
            : 'MODULE_ERR';
      const title =
        this.state.errorKind === 'CHUNK'
          ? `${this.props.moduleName} Updated`
          : this.state.errorKind === 'FIRESTORE_ASSERT'
            ? `${this.props.moduleName} Reconnecting`
            : `${this.props.moduleName} Interrupted`;
      return (
        <div className="flex justify-center py-4">
          <CampusNetworkErrorCard
            compact
            title={title}
            message={this.state.message}
            code={code}
            source={this.props.moduleName}
            onRetry={() => {
              if (this.state.errorKind === 'CHUNK') {
                if (!triggerSafeChunkReload()) window.location.reload();
                return;
              }
              this.setState({ hasError: false, message: '', errorKind: 'GENERIC' });
              if (this.props.onReset) this.props.onReset();
            }}
            onReload={this.state.errorKind === 'CHUNK' ? () => window.location.reload() : undefined}
            onDismiss={() => {
              this.setState({ hasError: false, message: '', errorKind: 'GENERIC' });
              if (this.props.onReset) this.props.onReset();
            }}
          />
        </div>
      );
    }

    return this.props.children;
  }
}
