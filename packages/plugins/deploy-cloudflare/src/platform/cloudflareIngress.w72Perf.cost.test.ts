import { describe, expect, it } from 'vitest';
import { prepareOwnedCloudflareIngress } from './cloudflareIngress.js';

describe('W72 cloudflareIngress O(R^2*D)->O(R*D) shadowing cost contract', () => {
    it('validates foreign route shadowing without O(R^2 * D) routes.findIndex rescans', () => {
        const foreignCount = 60;
        const desiredCount = 20;
        let foreignHostnameReads = 0;
        const foreignRules = Array.from({ length: foreignCount }, (_, i) => {
            const host = `foreign-${i}.other.test`;
            return {
                service: `http://foreign-${i}:8080`,
                get hostname() {
                    foreignHostnameReads += 1;
                    return host;
                },
            };
        });
        const desired = Array.from({ length: desiredCount }, (_, i) => ({
            hostname: `app-${i}.owned.test`,
            service: `http://caddy-${i}:8080`,
        }));
        const config = { ingress: [...foreignRules, { service: 'http_status:404' }] };

        const result = prepareOwnedCloudflareIngress({ config, owned: [], desired });
        expect(result.kind).toBe('prepared');
        if (result.kind === 'prepared') {
            expect(result.config.ingress).toHaveLength(foreignCount + desiredCount + 1);
        }
        expect(foreignHostnameReads).toBeLessThan(5_000);
    });
});
