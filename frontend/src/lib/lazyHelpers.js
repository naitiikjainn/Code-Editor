import { lazy, useState } from 'react';

const loaders = new WeakMap();

/**
 * Enhanced lazy loading with retry, timeout, and error boundary
 *
 * @param {Function} importFn - Dynamic import function () => import('./Component')
 * @param {Object} options - Options
 * @param {number} options.retries - Number of retries on failure
 * @param {number} options.retryDelay - Delay between retries in ms
 * @param {number} options.timeout - Timeout in ms (0 = no timeout)
 */
export const lazyWithRetry = (importFn, options = {}) => {
    const {
        retries = 3,
        retryDelay = 1000,
        timeout = 10000,
    } = options;

    const load = () => {
        const attempt = async (retriesLeft) => {
            try {
                // Add timeout if specified
                if (timeout > 0) {
                    return await Promise.race([
                        importFn(),
                        new Promise((_, reject) =>
                            setTimeout(() => reject(new Error('Component load timeout')), timeout)
                        ),
                    ]);
                }
                return await importFn();
            } catch (error) {
                if (retriesLeft > 0) {
                    // Wait before retrying
                    await new Promise(resolve => setTimeout(resolve, retryDelay));
                    return attempt(retriesLeft - 1);
                }
                throw error;
            }
        };

        return attempt(retries);
    };
    let pending;
    const start = () => pending ??= load().catch(error => {
        pending = undefined;
        throw error;
    });
    const component = lazy(start);
    loaders.set(component, start);
    return component;
};

/**
 * Preload a lazy component
 * Call this to start loading a component before it's needed
 */
export const preloadComponent = (lazyComponent) => {
    // React does not expose a public preload API for arbitrary lazy components.
    loaders.get(lazyComponent)?.().catch(() => {});
};

/**
 * Hook for preloading components on hover/focus
 */
export const usePreload = (lazyComponent) => {
    const [preloaded, setPreloaded] = useState(false);

    const preload = () => {
        if (!preloaded) {
            preloadComponent(lazyComponent);
            setPreloaded(true);
        }
    };

    return {
        onMouseEnter: preload,
        onFocus: preload,
    };
};
