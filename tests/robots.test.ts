import { describe, expect, it } from 'vitest';
import { checkRobots } from '../lib/audit/robots';

describe('checkRobots', () => {
  it('picks longest matching pattern and reports rule line numbers', () => {
    const robots = 'User-agent: *\nDisallow: /private\nAllow: /private/ok';
    const ok = checkRobots(robots, 'GPTBot', '/private/ok');
    expect(ok.allowed).toBe(true);
    expect(ok.line).toBe(3);

    const blocked = checkRobots(robots, 'GPTBot', '/private/x');
    expect(blocked.allowed).toBe(false);
    expect(blocked.line).toBe(2);
  });

  it('uses exact bot group instead of wildcard group', () => {
    const robots = 'User-agent: *\nDisallow: /\n\nUser-agent: GPTBot\nAllow: /';
    expect(checkRobots(robots, 'GPTBot', '/').allowed).toBe(true);
    expect(checkRobots(robots, 'ClaudeBot', '/').allowed).toBe(false);
  });

  it('shares a group across user-agent lines separated by sitemap and blank lines', () => {
    const robots =
      'User-agent: GPTBot\nSitemap: https://a.test/s.xml\n\nUser-agent: ClaudeBot\nDisallow: /';
    expect(checkRobots(robots, 'GPTBot', '/').allowed).toBe(false);
    expect(checkRobots(robots, 'ClaudeBot', '/').allowed).toBe(false);
  });

  it('merges all groups matching the same bot case-insensitively', () => {
    const robots = 'User-agent: GPTBot\nDisallow: /a\n\nUser-agent: gptbot\nDisallow: /b';
    expect(checkRobots(robots, 'GPTBot', '/a').allowed).toBe(false);
    expect(checkRobots(robots, 'GPTBot', '/b').allowed).toBe(false);
    expect(checkRobots(robots, 'GPTBot', '/c').allowed).toBe(true);
  });

  it('breaks equal-length ties in favor of Allow', () => {
    const robots = 'User-agent: *\nAllow: /p\nDisallow: /p';
    expect(checkRobots(robots, 'GPTBot', '/p').allowed).toBe(true);
  });

  it('supports wildcard and trailing end anchor', () => {
    const robots = 'User-agent: *\nDisallow: /*.pdf$';
    expect(checkRobots(robots, 'GPTBot', '/x/a.pdf').allowed).toBe(false);
    expect(checkRobots(robots, 'GPTBot', '/a.pdf?x=1').allowed).toBe(true);
  });

  it('treats empty Disallow value as no rule', () => {
    const robots = 'User-agent: *\nDisallow:';
    expect(checkRobots(robots, 'GPTBot', '/').allowed).toBe(true);
  });

  it('normalizes percent-encoding hex digits to uppercase before matching', () => {
    const robots = 'User-agent: *\nDisallow: /caf%c3%a9';
    expect(checkRobots(robots, 'GPTBot', '/caf%C3%A9').allowed).toBe(false);
  });
});
