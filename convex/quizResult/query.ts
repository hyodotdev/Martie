import {getAuthUserId} from '../utils/auth';
import {query} from '../_generated/server';
import {v} from 'convex/values';
import {paginationOptsValidator} from 'convex/server';

export const getLastUserQuizResult = query({
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return;

    // 가장 최근 퀴즈 결과 하나만 가져옴
    return await ctx.db
      .query('quizResults')
      .withIndex('by_user_and_date', (q) => q.eq('userId', userId))
      .order('desc')
      .first();
  },
});

export const getPaginatedResults = query({
  args: {
    isCorrect: v.optional(v.boolean()),
    paginationOpts: paginationOptsValidator,
    language: v.optional(
      v.union(v.literal('en'), v.literal('ko'), v.literal('ja')),
    ),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx).catch(() => null);
    const language = args.language || 'en';

    if (!userId) {
      return {
        page: [],
        isDone: true,
        continueCursor: null as string | null,
      };
    }

    // Get quiz results with pagination
    const {isCorrect} = args;
    const resultQuery =
      isCorrect === undefined
        ? ctx.db
            .query('quizResults')
            .withIndex('by_user_and_date', (q) => q.eq('userId', userId))
        : ctx.db
            .query('quizResults')
            .withIndex('by_user_and_correct', (q) =>
              q.eq('userId', userId).eq('isCorrect', isCorrect),
            );

    const paginationResult = await resultQuery
      .order('desc')
      .paginate(args.paginationOpts);

    if (paginationResult.page.length === 0) {
      return {
        page: [],
        isDone: true,
        continueCursor: paginationResult.continueCursor,
      };
    }

    // Get all quiz IDs from the paginated items (only current page)
    const quizIds = [
      ...new Set(paginationResult.page.map((item) => item.quizId)),
    ];

    // Fetch quiz data for all quiz IDs in one batch
    const quizzes = await Promise.all(
      quizIds.map((quizId) => ctx.db.get(quizId)),
    );

    // Create lookup maps for quiz data
    const quizDataMap = new Map();
    const quizKeyMap = new Map();

    quizzes.forEach((quiz) => {
      if (quiz) {
        quizDataMap.set(quiz._id, quiz);
        quizKeyMap.set(quiz._id, quiz.key);
      }
    });

    // Get unique keys for language lookup
    const quizKeys = [...quizKeyMap.values()].filter(Boolean);

    // Only fetch quiz titles for the specific keys we need
    // Use multiple targeted queries instead of loading all language entries
    const quizTitlePromises = quizKeys.map((key) =>
      ctx.db
        .query('quizLanguages')
        .withIndex('by_key_and_language', (q) =>
          q.eq('key', key).eq('language', language),
        )
        .filter((q) => q.eq(q.field('type'), 'question'))
        .first(),
    );

    const quizTitleResults = await Promise.all(quizTitlePromises);

    // Map quiz keys to their titles
    const titleMap = new Map();
    quizTitleResults.forEach((entry) => {
      if (entry) {
        titleMap.set(entry.key, entry.value);
      }
    });

    // Calculate accuracy stats by querying each quiz's stats separately
    // This avoids loading all user's quiz results at once
    const accuracyPromises = quizIds.map(async (quizId) => {
      // For each quiz, get only the attempts for that quiz
      const quizAttempts = await ctx.db
        .query('quizResults')
        .withIndex('by_user_and_quiz', (q) =>
          q.eq('userId', userId).eq('quizId', quizId),
        )
        .collect();

      const totalAttempts = quizAttempts.length;
      const correctAttempts = quizAttempts.filter((a) => a.isCorrect).length;
      const accuracy =
        totalAttempts > 0 ? (correctAttempts / totalAttempts) * 100 : 0;

      return {
        quizId,
        stats: {
          attempts: totalAttempts,
          correct: correctAttempts,
          accuracy: Math.round(accuracy * 10) / 10,
        },
      };
    });

    const accuracyResults = await Promise.all(accuracyPromises);

    // Create a map of quiz ID to accuracy stats
    const accuracyByQuiz = new Map();
    accuracyResults.forEach((result) => {
      accuracyByQuiz.set(result.quizId, result.stats);
    });

    // Enhance the items with quiz data, titles, and accuracy
    const enhancedItems = paginationResult.page.map((item) => {
      const quiz = quizDataMap.get(item.quizId);
      const quizKey = quiz ? quiz.key : null;
      const quizTitle = quizKey ? titleMap.get(quizKey) : null;

      return {
        ...item,
        quizLevel: quiz ? quiz.level : null,
        quizTitle: quizTitle || null,
        quizStats: accuracyByQuiz.get(item.quizId) || {
          attempts: 0,
          correct: 0,
          accuracy: 0,
        },
      };
    });

    return {
      page: enhancedItems,
      isDone: paginationResult.isDone,
      continueCursor: paginationResult.continueCursor,
    };
  },
});

export const getResultsStatsByCategory = query({
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);

    if (!userId) {
      return null;
    }

    // Running totals per category, kept by every answer that is saved.
    const totals = await ctx.db
      .query('rankCategories')
      .withIndex('by_user_and_category', (q) => q.eq('userId', userId))
      .collect();

    const stats = await Promise.all(
      totals.map(async (total) => {
        const category = await ctx.db.get(total.categoryId);
        if (!category || total.totalAttempts === 0) return null;
        const winRate = (total.correctAnswers / total.totalAttempts) * 100;
        return {
          categoryId: category._id,
          categoryName: category.name,
          totalAttempts: total.totalAttempts,
          correctAttempts: total.correctAnswers,
          winRate: Math.round(winRate * 10) / 10, // Round to 1 decimal place
        };
      }),
    );
    return stats.filter((entry) => entry !== null);
  },
});
