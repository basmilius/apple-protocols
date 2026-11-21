import type { ReactNode } from 'react';
import clsx from 'clsx';
import { ScrollArea } from '@adecore/ui';

type PanelBodyProps = {
    readonly children: ReactNode;
    readonly className?: string;
};

/** The scrolling page of a panel; a `CardGrid` inside lays its cards out. */
export function PanelBody({children, className}: PanelBodyProps) {
    return (
        <ScrollArea axis="both" className="@container h-full">
            <div className={clsx('p-3 @[520px]:p-6', className)}>
                {children}
            </div>
        </ScrollArea>
    );
}
