import {getAuthUserId} from '../utils/auth';
import {internalQuery, query} from '../_generated/server';
import {v} from 'convex/values';
import {paginationOptsValidator} from 'convex/server';
import type {Id} from '../_generated/dataModel';
import {getQuizLanguageMap} from '../quizLanguage/helpers';
import {displayedOptions} from '../quizResult/grading';

// src/constants.ts에 있는 QUIZ_LIMIT와 동일한 값 이어야 함
const CLIENT_QUIZ_LIMIT = 10;

export const listByCategory = internalQuery({
  args: {
    categoryId: v.id('categories'),
    level: v.number(),
  },
  handler: async (ctx, {categoryId, level}) => {
    return await ctx.db
      .query('quizzes')
      .withIndex('by_category_and_level', (q) =>
        q.eq('categoryId', categoryId).eq('level', level),
      )
      .collect();
  },
});

export const getByKey = internalQuery({
  args: {
    key: v.string(),
  },
  handler: async (ctx, {key}) => {
    return await ctx.db
      .query('quizzes')
      .withIndex('by_key', (q) => q.eq('key', key))
      .first();
  },
});

export const getQuizzesPaginated = query({
  args: {
    paginationOpts: paginationOptsValidator,
    language: v.optional(
      v.union(v.literal('en'), v.literal('ko'), v.literal('ja')),
    ),
    lastKey: v.optional(v.string()), // Add lastKey parameter to handle custom pagination
  },
  handler: async (ctx, {paginationOpts, language = 'en', lastKey}) => {
    try {
      // 사용자 인증 및 카테고리 필터링
      const userId = await getAuthUserId(ctx).catch(() => null);
      let categoryIds: Id<'categories'>[] | null = null;

      // Determine which pagination key to use (lastQuizCursor from profile or provided lastKey)
      let paginationKey = lastKey;

      if (userId) {
        // Get user profile to check for lastQuizCursor
        const userProfile = await ctx.db
          .query('userProfiles')
          .withIndex('by_user', (q) => q.eq('userId', userId))
          .first();

        if (userProfile?.lastQuizCursor) {
          // Use the cursor from the user profile instead of the provided lastKey
          paginationKey = userProfile.lastQuizCursor;
          console.log(
            `Using lastQuizCursor from user(${userId}):`,
            paginationKey,
          );
        }

        const userCategories = await ctx.db
          .query('userCategories')
          .withIndex('by_userId', (q) => q.eq('userId', userId))
          .collect();

        if (userCategories.length > 0) {
          categoryIds = userCategories.map((uc) => uc.categoryId);
        }
      }

      // Start reading at the cursor: a filter would read every quiz already
      // solved on each page.
      const quizzesAfter = (afterKey: string | undefined) => {
        const quizzes = (
          afterKey === undefined
            ? ctx.db.query('quizzes').withIndex('by_key')
            : ctx.db
                .query('quizzes')
                .withIndex('by_key', (q) => q.gt('key', afterKey))
        ).order('asc');
        return categoryIds
          ? quizzes.filter((q) =>
              q.or(
                ...categoryIds!.map((id) => q.eq(q.field('categoryId'), id)),
              ),
            )
          : quizzes;
      };

      // Every quiz solved: start over. Convex allows one paginate() per
      // function, so look before paginating.
      const hasMore =
        paginationKey === undefined ||
        (await quizzesAfter(paginationKey).first()) !== null;
      const paginatedResult = await quizzesAfter(
        hasMore ? paginationKey : undefined,
      ).paginate({
        ...paginationOpts,
        numItems: paginationOpts.numItems
          ? paginationOpts.numItems
          : CLIENT_QUIZ_LIMIT,
      });

      // 언어 데이터 처리를 위한 퀴즈 키 수집
      const quizKeys = paginatedResult.page
        .flatMap((quiz) => [
          quiz.key,
          quiz.answerKey,
          ...quiz.options.map((opt) => opt.key),
        ])
        .filter(Boolean);

      const selectedLanguage = language as 'en' | 'ko' | 'ja';
      const langMap = await getQuizLanguageMap(
        ctx,
        quizKeys,
        selectedLanguage,
      );

      // 출제자 정보 일괄 조회
      const creatorUserIds = [
        ...new Set(
          paginatedResult.page
            .map((q) => q.creatorUserId)
            .filter((id): id is Id<'users'> => !!id),
        ),
      ];

      const creatorProfiles = await Promise.all(
        creatorUserIds.map((uid) =>
          ctx.db
            .query('userProfiles')
            .withIndex('by_user', (q) => q.eq('userId', uid))
            .first(),
        ),
      );

      const creatorMap = new Map<
        string,
        {name: string; avatarUrl: string | null}
      >();
      for (const profile of creatorProfiles) {
        if (profile && !profile.deletedAt) {
          let avatarUrl: string | null = null;
          if (profile.avatarUrlId) {
            try {
              avatarUrl = await ctx.storage.getUrl(profile.avatarUrlId);
            } catch {}
          }
          creatorMap.set(profile.userId, {
            name: profile.displayName,
            avatarUrl,
          });
        }
      }

      // 퀴즈 데이터 보강
      const enrichedItems = paginatedResult.page.map((quiz) => {
        const shuffledOptions = displayedOptions(quiz._id, quiz.options);
        const creator = quiz.creatorUserId
          ? creatorMap.get(quiz.creatorUserId)
          : undefined;
        return {
          ...quiz,
          description: langMap.get(quiz.key) || quiz.key || '',
          answerDescription: langMap.get(quiz.answerKey) || '',
          options: shuffledOptions.map((opt) => ({
            ...opt,
            description: langMap.get(opt.key) || opt.key || '',
          })),
          creatorName: creator?.name,
          creatorAvatarUrl: creator?.avatarUrl ?? undefined,
        };
      });

      // Store the last key for custom pagination if available
      const lastItem = paginatedResult.page[paginatedResult.page.length - 1];
      const lastItemKey = lastItem?.key;

      // 페이지네이션 결과 반환
      return {
        page: enrichedItems,
        continueCursor: paginatedResult.continueCursor, // 문자열로 보장됨
        isDone: paginatedResult.isDone,
        lastKey: lastItemKey, // Return the last key for manual pagination
      };
    } catch (error) {
      console.error('Error in getQuizzesPaginated:', error);
      return {
        page: [],
        continueCursor: '',
        isDone: true,
        lastKey: null,
      };
    }
  },
});

export const getByKeys = internalQuery({
  args: {
    keys: v.array(v.string()),
  },
  handler: async (ctx, {keys}) => {
    return await ctx.db
      .query('quizzes')
      .filter((q) =>
        q.and(q.or(...keys.map((key) => q.eq(q.field('key'), key)))),
      )
      .collect();
  },
});

// New function to fetch quizzes by type and category
export const getQuizzesByCategory = internalQuery({
  args: {
    categoryId: v.id('categories'),
  },
  handler: async (ctx, {categoryId}) => {
    return await ctx.db
      .query('quizzes')
      .withIndex('by_category', (q) => q.eq('categoryId', categoryId))
      .collect();
  },
});

// New function to fetch all quizzes by type
export const getQuizzes = internalQuery({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query('quizzes').collect();
  },
});

/**
 * 모든 퀴즈 키를 가져오는 쿼리
 */
export const getAllQuizKeys = internalQuery({
  args: {},
  handler: async (ctx) => {
    const quizzes = await ctx.db.query('quizzes').collect();
    return quizzes.map((quiz) => ({
      _id: quiz._id,
      key: quiz.key,
    }));
  },
});
