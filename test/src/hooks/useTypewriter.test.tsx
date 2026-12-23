import {act, renderHook} from '@testing-library/react-native';
import {useTypewriter} from '../../../src/hooks/useTypewriter';

const advance = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

describe('useTypewriter', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('keeps typing when the caller passes a new callback on every render', async () => {
    const onComplete = jest.fn();
    // The delay is longer than the time between renders.
    const {result, rerender} = await renderHook(
      ({text}: {text: string}) =>
        useTypewriter(text, 10, 50, () => onComplete(text)),
      {initialProps: {text: 'abc'}},
    );

    for (let i = 0; i < 3; i++) {
      await advance(30);
      await rerender({text: 'abc'});
    }
    await advance(30);

    expect(result.current).toBe('abc');
    expect(onComplete.mock.calls).toEqual([['abc']]);

    // Nothing starts again once the text is typed.
    const startInterval = jest.spyOn(globalThis, 'setInterval');
    await rerender({text: 'abc'});
    await advance(100);
    expect(startInterval).not.toHaveBeenCalled();
    startInterval.mockRestore();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('types a new text from the start', async () => {
    const onComplete = jest.fn();
    const {result, rerender} = await renderHook(
      ({text}: {text: string}) =>
        useTypewriter(text, 10, 0, () => onComplete(text)),
      {initialProps: {text: 'abc'}},
    );
    await advance(100);

    await rerender({text: 'xy'});
    expect(result.current).toBe('');
    await advance(100);

    expect(result.current).toBe('xy');
    expect(onComplete.mock.calls).toEqual([['abc'], ['xy']]);
  });
});
