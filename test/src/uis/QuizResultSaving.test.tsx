import {act, render} from '@testing-library/react-native';
import React from 'react';
import Result from '../../../src/uis/QuizView/Result';
import type {QuizWithDescriptions} from '../../../src/types';

const mockSave = jest.fn().mockResolvedValue(undefined);
jest.mock('cpk-ui', () => ({
  useCPK: () => ({theme: {}, media: {isTablet: false}}),
}));
jest.mock('convex/react', () => ({
  useMutation: () => mockSave,
  useConvexAuth: () => ({isAuthenticated: true}),
}));
jest.mock('expo-audio', () => ({
  useAudioPlayer: () => ({seekTo: jest.fn(), play: jest.fn()}),
}));
jest.mock('../../../src/sounds', () => ({AUDIO_CORRECT: 1, AUDIO_INCORRECT: 2}));
jest.mock('../../../src/uis/QuizView/Result/ResultMobile', () => () => null);
jest.mock('../../../src/uis/QuizView/Result/ResultTablet', () => () => null);

const quiz: QuizWithDescriptions = {
  _id: 'quiz-1' as QuizWithDescriptions['_id'],
  _creationTime: 0,
  key: 'k',
  answerKey: 'a',
  categoryId: 'category-1' as QuizWithDescriptions['categoryId'],
  indexes: [],
  level: 1,
  options: [{key: 'a', description: 'A', isAnswer: true}],
  description: 'Q',
  answerDescription: 'A',
};

it.each([
  [undefined, 1],
  [false, 0],
])('savesResult=%s saves the answer %i times', async (savesResult, times) => {
  mockSave.mockClear();
  await render(
    <Result
      quiz={quiz}
      selectedOption={quiz.options[0]}
      onContinue={jest.fn()}
      timeSpentMs={1000}
      savesResult={savesResult}
    />,
  );
  await act(async () => {});
  expect(mockSave).toHaveBeenCalledTimes(times);
});
