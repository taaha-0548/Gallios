/**
 * Per-environment addresses for institution-registry entries.
 *
 * The registry file holds the docker-compose addresses (http://bank001-server:3000, http://localhost:3001). On a hosted
 * platform the addresses are assigned at deploy time, so they are supplied through the environment instead and the same
 * file keeps working everywhere. Both platform-core and connector-stubs apply this after loading the file.
 *
 *   PROVIDER_HOSTPORT_<PROVIDER_ID>    internal "host:port" of the provider  ->  baseUrl = http://<value>
 *   PROVIDER_PUBLIC_URL_<PROVIDER_ID>  the provider's public URL (the customer's browser opens its consent page)
 *                                                                              ->  publicBaseUrl = <value>
 *
 * <PROVIDER_ID> is the entry's providerId (BANK001, CB001 ...). Entries without an override keep their file values.
 */
export interface RegistryEntryLike {
  baseUrl: string;
  publicBaseUrl?: string;
  providerId?: string;
}

export function applyRegistryOverrides<T extends RegistryEntryLike>(
  entries: Record<string, T>,
  env: Record<string, string | undefined>,          // pass process.env (this package has no Node typings)
): void {
  for (const entry of Object.values(entries)) {
    const id = entry.providerId;
    if (!id) continue;
    const hostPort = env[`PROVIDER_HOSTPORT_${id}`]?.trim();
    if (hostPort) entry.baseUrl = /^https?:\/\//.test(hostPort) ? hostPort : `http://${hostPort}`;
    const publicUrl = env[`PROVIDER_PUBLIC_URL_${id}`]?.trim();
    if (publicUrl) entry.publicBaseUrl = publicUrl;
  }
}
