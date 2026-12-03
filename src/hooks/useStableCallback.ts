import { useCallback, useLayoutEffect, useRef } from "react";

/**
 * A function whose identity never changes but always calls the latest `fn`.
 * Lets memoized children (React.memo) skip re-rendering when a parent passes
 * handlers that close over fresh state.
 */
export function useStableCallback<T extends (...args: any[]) => any>(fn: T): T {
    const ref = useRef(fn);
    useLayoutEffect(() => {
        ref.current = fn;
    });
    return useCallback(((...args: any[]) => ref.current(...args)) as T, []);
}
