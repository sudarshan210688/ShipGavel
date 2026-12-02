import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from '../src/App';
import { PAGES } from '../src/pages/pages';
import { colors, fonts } from '../src/theme/tokens';

describe('P0 smoke', () => {
  it('renders the nav with all 7 pages and opens the default page', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    );
    const nav = screen.getByRole('navigation', { name: 'Main' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(PAGES.map((p) => p.name));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Loader');
  });

  it.each(PAGES)('route $path shows its title', (page) => {
    render(
      <MemoryRouter initialEntries={[page.path]}>
        <App />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(page.name);
  });

  it('keeps index.css @theme in sync with tokens.ts', () => {
    const css = readFileSync(resolve(__dirname, '../src/index.css'), 'utf8');
    for (const [name, value] of Object.entries(colors)) {
      expect(css).toContain(`--color-${name}: ${value};`);
    }
    for (const [name, value] of Object.entries(fonts)) {
      expect(css).toContain(`--font-${name}: ${value};`);
    }
  });
});
