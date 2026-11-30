/**
 *  AskDataCard.test.tsx
 *
 *  @copyright 2026 Digital Aid Seattle
 *
 */
import { describe, test, expect, vi, afterEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import AskDataCard from './AskDataCard';
import { ASK_DATA_SUGGESTED_QUESTIONS } from '../../types/constants';

const ask = vi.fn();
let isWaking = false;
vi.mock('../../hooks/useAskData', () => ({
  useAskData: () => ({
    answer: null,
    isLoading: isWaking,
    isWaking,
    error: null,
    ask,
    reset: vi.fn(),
  }),
}));

describe('AskDataCard', () => {
  afterEach(() => {
    isWaking = false;
  });

  test('focus shows the suggestions, and picking one sends it', () => {
    render(<AskDataCard />);
    fireEvent.focus(screen.getByLabelText('Ask the data'));

    expect(screen.getByText('Suggested')).toBeInTheDocument();
    for (const question of ASK_DATA_SUGGESTED_QUESTIONS) {
      expect(screen.getByText(question)).toBeInTheDocument();
    }

    fireEvent.click(screen.getByText(ASK_DATA_SUGGESTED_QUESTIONS[0]));
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(ask).toHaveBeenCalledWith(ASK_DATA_SUGGESTED_QUESTIONS[0]);
  });

  test('shows Waking up… while the database wakes', () => {
    isWaking = true;
    render(<AskDataCard />);
    expect(screen.getByText('Waking up…')).toBeInTheDocument();
  });
});
