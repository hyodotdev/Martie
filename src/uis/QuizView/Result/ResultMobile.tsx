/**
 * @name ResultMobile
 *
 * 모바일 화면용 퀴즈 결과 컴포넌트
 */
import {styled, css} from 'kstyled';
import {Button, Typography} from 'cpk-ui';
import Animated from 'react-native-reanimated';
import Bubble from '../../Bubble/Bubble';
import MartieCommentator from '../../MartieCommentator';
import {answerMood} from '../../MartieCommentator/lines';
import {t} from '../../../STRINGS';
import {Linking, ScrollView, View} from 'react-native';
import {ImpactFeedbackStyle} from 'expo-haptics';
import {useRouter} from 'expo-router';
import {ResultUIProps} from './types';
import {QuizOptionWithDescription} from '../../../types';
import {useModelStatus} from '../../../hooks/useModelStatus';
import {logError} from '../../../utils/error';

function ResultMobile({
  quiz,
  selectedOption,
  onContinue,
  isContinuePending,
  bubbleAnimatedStyle,
  imageAnimatedStyle,
  buttonAnimatedStyle,
  theme,
  isCorrect,
  allowStudyInDetail,
  isLastQuestion,
}: ResultUIProps): JSX.Element {
  const {push} = useRouter();
  const {isNotSupported, isError} = useModelStatus();
  const aiUnavailable = isNotSupported || isError;

  const handleStudyInDetail = () => {
    if (aiUnavailable) {
      const query = encodeURIComponent(quiz.description);
      void Linking.openURL(`https://www.google.com/search?q=${query}`).catch(
        (error) => logError(error, 'open-google-search'),
      );
    } else {
      push({
        pathname: '/chat',
        params: {
          question: t('common.tellMeAboutQuestion', {
            question: quiz.description,
          }),
        },
      });
    }
  };

  return (
    <Container>
      <ScrollView
        contentContainerStyle={css`
          flex-grow: 1;
        `}
      >
        <Content>
          <Animated.View
            style={[
              bubbleAnimatedStyle,
              css`
                padding: 0 24px;
                width: 100%;
              `,
            ]}
          >
            <Bubble
              style={css`
                margin-top: -66px;
              `}
              text={
                isCorrect ? (
                  <View
                    style={css`
                      justify-content: center;
                      align-items: center;
                      gap: 2px;
                    `}
                  >
                    <Typography.Heading5
                      style={css`
                        text-align: center;
                      `}
                    >
                      {selectedOption.description}
                    </Typography.Heading5>
                    <Typography.Heading5
                      style={css`
                        color: ${theme.role.success};
                      `}
                    >
                      {t('common.isCorrect')}
                    </Typography.Heading5>
                  </View>
                ) : (
                  <View
                    style={css`
                      justify-content: center;
                      align-items: center;
                      gap: 2px;
                    `}
                  >
                    <Typography.Heading5
                      style={css`
                        color: ${theme.role.danger};
                      `}
                    >
                      {t('common.isIncorrect')}
                    </Typography.Heading5>
                    <Typography.Heading5
                      style={css`
                        text-align: center;
                      `}
                    >
                      {t('common.answerIs', {
                        answer: quiz.options.find(
                          (opt: QuizOptionWithDescription) => opt.isAnswer,
                        )?.description,
                      })}
                    </Typography.Heading5>
                  </View>
                )
              }
              styles={{
                text: css`
                  font-size: 16px;
                  line-height: 22px;
                `,
              }}
            />
          </Animated.View>
          <Animated.View style={imageAnimatedStyle}>
            <MartieCommentator
              mood={answerMood(isCorrect, selectedOption.key)}
              seed={quiz._id}
              size={150}
            />
          </Animated.View>
        </Content>
      </ScrollView>
      <Animated.View
        style={[
          buttonAnimatedStyle,
          css`
            background-color: ${theme.bg.paper};
            padding: 20px;
            align-self: stretch;
            gap: 20px;
            border-top-left-radius: 16px;
            border-top-right-radius: 16px;
          `,
        ]}
      >
        {allowStudyInDetail && (
          <Button
            hapticFeedback={ImpactFeedbackStyle.Soft}
            onPress={handleStudyInDetail}
            text={
              aiUnavailable
                ? t('quizResult.searchOnWeb')
                : t('quizResult.studyInDetail')
            }
            borderRadius={24}
            disabled={isContinuePending}
            color="light"
            style={css`
              margin-top: 4px;
              width: 100%;
            `}
            styles={{
              container: css`
                padding: 8px 0;
                opacity: ${isContinuePending ? 0.7 : 1};
                background-color: ${theme.bg.basic};
              `,
              text: css`
                font-size: 14px;
                font-weight: bold;
              `,
            }}
          />
        )}
        <Typography.Body2
          style={css`
            font-weight: bold;
            text-align: center;
            font-size: 14px;
          `}
        >
          {quiz.answerDescription || ''}
        </Typography.Body2>
        <Button
          hapticFeedback={ImpactFeedbackStyle.Soft}
          onPress={onContinue}
          text={
            isLastQuestion ? t('common.complete') : t('common.nextQuestion')
          }
          borderRadius={12}
          disabled={isContinuePending}
          color={isCorrect ? 'success' : 'danger'}
          style={css`
            margin: 12px 0 16px 0;
            width: 100%;
          `}
          styles={{
            container: css`
              height: 56px;
              opacity: ${isContinuePending ? 0.7 : 1};
            `,
            text: css`
              font-size: 16px;
              font-weight: bold;
            `,
          }}
        />
      </Animated.View>
    </Container>
  );
}

const Container = styled.View`
  flex: 1;
`;

const Content = styled.View`
  flex: 1;
  align-items: center;
  justify-content: center;
  gap: 16px;
`;

export default ResultMobile;
