interface GoogleCredentialResponse {
  credential: string;
}

interface GoogleRevocationResponse {
  successful: boolean;
  error: string;
}

interface GoogleId {
  initialize(config: {
    client_id: string;
    callback: (response: GoogleCredentialResponse) => void;
  }): void;
  renderButton(parent: HTMLElement, options: Record<string, string>): void;
  disableAutoSelect(): void;
  revoke(hint: string, callback?: (response: GoogleRevocationResponse) => void): void;
}

declare global {
  interface Window {
    google?: {
      accounts: {
        id: GoogleId;
      };
    };
  }
}

export {};
