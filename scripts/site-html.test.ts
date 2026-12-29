import { describe, expect, it } from 'vitest';
import { escapeHtml, fillSite, siteVersion } from './site-html.ts';

describe('escapeHtml', () => {
  it('escapes everything HTML would read as markup', () => {
    expect(escapeHtml(`a < b && c > "d" 'e'`)).toBe('a &lt; b &amp;&amp; c &gt; &quot;d&quot; &#39;e&#39;');
  });
});

describe('siteVersion', () => {
  it('accepts a tag or a plain version', () => {
    expect([siteVersion('v0.2.0', '0.1.0'), siteVersion('0.2.0', '0.1.0')]).toEqual(['0.2.0', '0.2.0']);
  });

  it('falls back to package.json when the environment has nothing', () => {
    expect([siteVersion(undefined, '0.1.0'), siteVersion('', '0.1.0'), siteVersion('  ', '0.1.0')]).toEqual(['0.1.0', '0.1.0', '0.1.0']);
  });

  it('refuses anything else', () => {
    expect(() => siteVersion('main', '0.1.0')).toThrow('main');
    expect(() => siteVersion('v1.2', '0.1.0')).toThrow('v1.2');
  });
});

describe('fillSite', () => {
  it('fills compose file and version, escaped', () => {
    const html = '<pre><code>{{compose}}</code></pre><a href="/releases/tag/v{{version}}">v{{version}}</a>';
    expect(fillSite(html, { compose: "image: 'x'\n# a < b\n\n", version: '0.2.0' })).toBe(
      '<pre><code>image: &#39;x&#39;\n# a &lt; b</code></pre><a href="/releases/tag/v0.2.0">v0.2.0</a>',
    );
  });

  it('keeps dollar signs as they are', () => {
    // String.replaceAll liest $$, $& und $' im Ersatztext als Muster
    expect(fillSite('<code>{{compose}}</code>', { compose: "command: echo $$HOME '$'x $&", version: '0.2.0' })).toBe(
      '<code>command: echo $$HOME &#39;$&#39;x $&amp;</code>',
    );
  });

  it('leaves pages without placeholders alone', () => {
    expect(fillSite('<p>Impressum</p>', { compose: 'x', version: '0.2.0' })).toBe('<p>Impressum</p>');
  });
});
