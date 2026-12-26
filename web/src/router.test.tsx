import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { Link, navigate, usePath } from './router.tsx';

function Probe() {
  const path = usePath();
  return (
    <>
      <p>Pfad {path}</p>
      <Link to="/verlauf" current={path === '/verlauf'}>
        Verlauf
      </Link>
    </>
  );
}

it('follows links, navigate() and the back button without reloading', async () => {
  const { unmount } = render(<Probe />);
  const link = screen.getByRole('link', { name: 'Verlauf' });
  expect(link).not.toHaveAttribute('aria-current');
  await userEvent.click(link);
  expect(screen.getByText('Pfad /verlauf')).toBeInTheDocument();
  expect(link).toHaveAttribute('aria-current', 'page');

  act(() => navigate('/werte'));
  expect(screen.getByText('Pfad /werte')).toBeInTheDocument();
  const length = history.length;
  act(() => navigate('/werte'));
  expect(history.length).toBe(length);

  history.replaceState(null, '', '/steuern');
  act(() => void dispatchEvent(new PopStateEvent('popstate')));
  expect(screen.getByText('Pfad /steuern')).toBeInTheDocument();
  unmount();
});

it('leaves modified clicks to the browser', () => {
  render(<Probe />);
  const event = fireEvent.click(screen.getByRole('link'), { ctrlKey: true });
  expect(event).toBe(true);
  expect(screen.getByText('Pfad /')).toBeInTheDocument();
});
