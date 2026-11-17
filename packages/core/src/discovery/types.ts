/** One service instance that an mDNS scan found. */
export type DiscoveryResult = {
    /** The mDNS host name, e.g. `Woonkamer-TV.local`. */
    readonly id: string;
    readonly fqdn: string;

    /** The preferred address: the first IPv4 address, or an IPv6 address for a host without one. */
    readonly address: string;

    /** Every address of the host, IPv4 first, then routable IPv6, then link-local IPv6 with its `%zone`. */
    readonly addresses: readonly string[];

    readonly txt: Readonly<Record<string, string>>;
    readonly service: {
        readonly port: number;
        readonly protocol: 'tcp' | 'udp';
        readonly type: string;
    };
};

export type DiscoverOptions = {
    /** Reuse a scan that is less than 30 seconds old. Default: true. */
    readonly useCache?: boolean;
};
