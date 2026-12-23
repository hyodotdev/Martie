import {styled, css} from 'kstyled';
import {Stack} from 'expo-router';
import {Typography, useCPK} from 'cpk-ui';
import {useRef} from 'react';
import {toast} from '@backpackapp-io/react-native-toast';
import {View, type ViewInstance} from 'react-native';
import {ImpactFeedbackStyle} from 'expo-haptics';
import {captureRef} from 'react-native-view-shot';
import {shareAsync} from 'expo-sharing';

import {t} from '../src/STRINGS';
import {LOG_EVENTS, logEvent} from '../src/utils/analytics';
import {logError} from '../src/utils/error';
import {Image} from 'expo-image';
import {IC_MARTIE_SMILE} from '../src/icons';
import ProgressBar from '../src/uis/ProgressBar';
import {useQuery} from 'convex/react';
import {api} from '../convex/_generated/api';
import {levelProgress} from '../convex/user/levels';
import {GestureHandlerButton} from '../src/uis/GestureHandlerButton';

function QuizLevel(): JSX.Element {
  const contentRef = useRef<ViewInstance>(null);
  const currentUser = useQuery(api.user.queries.currentUser);
  const {theme} = useCPK();

  const userName = currentUser?.displayName || '';
  const userLevel = currentUser?.level || 1;
  const userPoints = currentUser?.totalPoints || 0;
  const {progress, pointsNeeded} = levelProgress(userLevel, userPoints);

  // Interstitial ad removed for this screen

  const isCapturingRef = useRef(false);
  const capture = async (): Promise<void> => {
    if (!contentRef.current || isCapturingRef.current) {
      return;
    }

    isCapturingRef.current = true;
    try {
      const uri = await captureRef(contentRef, {
        format: 'png',
        quality: 0.8,
      });

      if (uri) {
        await shareAsync(uri, {
          dialogTitle: t('common.martieScore'),
          mimeType: 'image/png',
        });

        logEvent(LOG_EVENTS.CAPTURE_LEVEL_RESULT);
      } else {
        throw new Error('Failed to capture view');
      }
    } catch (error) {
      logError(error);
      toast.error(t('error.tryAgain'));
    } finally {
      isCapturingRef.current = false;
    }
  };

  return (
    <Container>
      <Stack.Screen
        options={{
          title: '',
          headerRight: () => (
            <GestureHandlerButton
              hapticFeedback={ImpactFeedbackStyle.Soft}
              borderRadius={12}
              text={t('common.screenCapture')}
              onPress={capture}
              styles={{
                container: css`
                  min-height: 38px;
                  padding: 0 14px;
                  background-color: ${theme.bg.bubble};
                  border-color: ${theme.role.border};
                  border-width: 1px;
                `,
                text: css`
                  color: ${theme.text.basic};
                  font-size: 14px;
                  font-weight: bold;
                `,
              }}
            />
          ),
        }}
      />
      <Content
        ref={contentRef}
        collapsable={false}
        style={css`
          padding-bottom: ${60 + 'px'};
        `}
      >
        <>
          <Typography.Heading2>
            {userName
              ? t('quizLevel.userCleverLevel', {userName})
              : t('common.cleverIndex')}
          </Typography.Heading2>
          <Image
            source={IC_MARTIE_SMILE}
            style={css`
              width: 150px;
              height: 150px;
            `}
          />
          <View
            style={css`
              padding: 0 48px;
              width: 100%;
              gap: 12px;
            `}
          >
            <View
              style={css`
                align-self: stretch;
                flex-direction: row;
                justify-content: space-between;
                align-items: center;
              `}
            >
              <Typography.Heading3>Lv.{userLevel}</Typography.Heading3>
              {pointsNeeded === null ? null : (
                <Typography.Body1
                  style={css`
                    color: ${theme.text.disabled};
                  `}
                >
                  Lv.{userLevel + 1}
                </Typography.Body1>
              )}
            </View>
            <View
              style={css`
                flex-direction: row;
              `}
            >
              <ProgressBar progress={progress} variant="striped" />
            </View>
          </View>
          <Typography.Body3
            style={css`
              font-weight: bold;
              text-align: center;
              padding: 0 48px;
            `}
          >
            {pointsNeeded === null
              ? t('quizLevel.maxLevel')
              : t('quizLevel.levelDescription', {pointsNeeded})}
          </Typography.Body3>
        </>
      </Content>
    </Container>
  );
}

export default QuizLevel;

const Container = styled.View`
  flex: 1;
  background-color: ${({theme}) => theme.bg.basic};
`;

const Content = styled.View`
  flex: 1;
  align-self: stretch;
  justify-content: center;
  align-items: center;
  gap: 56px;
`;
