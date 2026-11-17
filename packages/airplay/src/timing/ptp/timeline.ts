/** Offset samples kept for the filter: two seconds, as every Sync and every DelayResp adds one. */
const SAMPLE_COUNT = 32;

/** Samples needed before the offset counts as known: enough for one without event loop delay. */
const READY_SAMPLES = 12;

type Sample = {
    readonly offset: bigint;
    readonly delay: bigint;
};

/**
 * The PTP timeline a receiver plays on: the identity of its grandmaster and the offset between our
 * local PTP clock and that grandmaster. As grandmaster ourselves the offset is zero. As a slave the
 * offset comes from Sync, FollowUp, DelayReq and DelayResp, and the sample with the shortest path
 * delay of the last {@link SAMPLE_COUNT} wins, because event loop latency only ever adds delay.
 * For the same reason a sample with a negative delay is wrong and does not count.
 */
export class PtpTimeline {
    /** The clock identity of the grandmaster, the clock ID in an RTCP time announce. */
    get grandmasterIdentity(): Buffer {
        return this.#grandmasterIdentity;
    }

    /** Whether network time is known: as grandmaster at once, as a slave after a few samples. */
    get isReady(): boolean {
        return this.#isMaster || this.#samples.length >= READY_SAMPLES;
    }

    /** Samples in the filter, at most {@link SAMPLE_COUNT}. */
    get sampleCount(): number {
        return this.#samples.length;
    }

    /** Path delay of the sample the offset comes from, in nanoseconds; null without one. */
    get delay(): bigint | null {
        return this.#best()?.delay ?? null;
    }

    /** Local clock minus grandmaster clock, in nanoseconds. */
    get offset(): bigint {
        return this.#best()?.offset ?? 0n;
    }

    #grandmasterIdentity: Buffer;
    #isMaster: boolean = true;
    #samples: Sample[] = [];
    #masterToSlave?: bigint;
    #slaveToMaster?: bigint;

    constructor(ownIdentity: Buffer) {
        this.#grandmasterIdentity = ownIdentity;
    }

    /** We are the grandmaster: network time is our local PTP clock. */
    lead(ownIdentity: Buffer): void {
        this.#grandmasterIdentity = ownIdentity;
        this.#isMaster = true;
        this.#reset();
    }

    /** Another clock is the grandmaster; the offset has to be measured again. */
    follow(grandmasterIdentity: Buffer): void {
        this.#grandmasterIdentity = grandmasterIdentity;
        this.#isMaster = false;
        this.#reset();
    }

    /**
     * Records a Sync from the grandmaster.
     *
     * @param originNs - When the grandmaster sent it, from the FollowUp, on its clock.
     * @param receivedNs - When it arrived, on our clock.
     */
    addSync(originNs: bigint, receivedNs: bigint): void {
        this.#masterToSlave = receivedNs - originNs;
        this.#sample();
    }

    /**
     * Records a DelayReq and its DelayResp.
     *
     * @param sentNs - When the DelayReq left, on our clock.
     * @param receivedNs - When the grandmaster received it, on its clock.
     */
    addDelay(sentNs: bigint, receivedNs: bigint): void {
        this.#slaveToMaster = receivedNs - sentNs;
        this.#sample();
    }

    /** Converts a time on our local PTP clock to the grandmaster's clock. */
    toNetworkTime(localNs: bigint): bigint {
        return localNs - this.offset;
    }

    #reset(): void {
        this.#samples = [];
        this.#masterToSlave = undefined;
        this.#slaveToMaster = undefined;
    }

    #best(): Sample | null {
        if (this.#isMaster || this.#samples.length === 0) {
            return null;
        }

        let best = this.#samples[0];

        for (const sample of this.#samples) {
            if (sample.delay < best.delay) {
                best = sample;
            }
        }

        return best;
    }

    #sample(): void {
        if (this.#isMaster || this.#masterToSlave === undefined || this.#slaveToMaster === undefined) {
            return;
        }

        const delay = (this.#masterToSlave + this.#slaveToMaster) / 2n;

        if (delay < 0n) {
            return;
        }

        this.#samples.push({
            offset: (this.#masterToSlave - this.#slaveToMaster) / 2n,
            delay
        });

        if (this.#samples.length > SAMPLE_COUNT) {
            this.#samples.shift();
        }
    }
}
