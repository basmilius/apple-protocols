import type { Channel } from './channel';
import * as Messages from './messages';
import type { UserAccount } from './types';

/** User accounts on the device. */
export class Accounts {
    readonly #channel: Channel;

    constructor(channel: Channel) {
        this.#channel = channel;
    }

    async list(): Promise<UserAccount[]> {
        const reply = await this.#channel.exchange(Messages.fetchUserAccounts());

        return Object.entries(reply._c as Record<string, string>).map(([accountId, name]) => ({accountId, name}));
    }

    async switch(accountId: string): Promise<void> {
        await this.#channel.exchange(Messages.switchUserAccount(accountId));
    }

    /** Tells the device which iCloud account (alternate DSID) this controller is active on. */
    async switchActive(iCloudAltDSID: string): Promise<void> {
        await this.#channel.exchange(Messages.switchActiveUserAccount(iCloudAltDSID));
    }
}
