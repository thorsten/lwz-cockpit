import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { useTheme } from './theme.ts';

function Probe() {
  const { theme, next, cycle } = useTheme();
  return (
    <button type="button" onClick={cycle}>
      {theme}/{next}
    </button>
  );
}

it('cycles system, light, dark and remembers the choice', async () => {
  render(<Probe />);
  const button = screen.getByRole('button');
  expect(button).toHaveTextContent('system/light');
  await userEvent.click(button);
  expect(button).toHaveTextContent('light/dark');
  expect([document.documentElement.dataset.theme, localStorage.getItem('lwz-theme')]).toEqual(['light', 'light']);
  await userEvent.click(button);
  expect(document.documentElement.dataset.theme).toBe('dark');
  await userEvent.click(button);
  expect([document.documentElement.dataset.theme, localStorage.getItem('lwz-theme')]).toEqual([undefined, null]);
});

it('starts with the stored choice and survives a blocked storage', async () => {
  localStorage.setItem('lwz-theme', 'dark');
  render(<Probe />);
  expect(screen.getByRole('button')).toHaveTextContent('dark/system');
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  render(<Probe />);
  const fresh = screen.getAllByRole('button')[1] as HTMLElement;
  expect(fresh).toHaveTextContent('system/light');
  await userEvent.click(screen.getAllByRole('button')[0] as HTMLElement);
  expect(document.documentElement.dataset.theme).toBeUndefined();
});
