import type { Socket } from "socket.io-client";

export function socketEvent<T = unknown>(client: Socket, name: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      client.off(name, receive);
      reject(new Error(`Timed out waiting for ${name}`));
    }, 3000);
    function receive(value: T) {
      clearTimeout(timer);
      resolve(value);
    }
    client.once(name, receive);
  });
}
