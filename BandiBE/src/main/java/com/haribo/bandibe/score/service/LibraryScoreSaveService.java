package com.haribo.bandibe.score.service;

import com.haribo.bandibe.auth.security.UserPrincipal;
import com.haribo.bandibe.job.domain.MusicJob;
import com.haribo.bandibe.job.domain.ScoreResult;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * library 파트 저장을 job마다 독립 트랜잭션으로 처리해, 한 파트 실패가 전체 요청을 500으로 만들지 않게 합니다.
 */
@RequiredArgsConstructor
@Service
public class LibraryScoreSaveService {

    private final ScoreDownloadHistoryService scoreDownloadHistoryService;

    @Transactional(propagation = Propagation.REQUIRES_NEW, noRollbackFor = DataIntegrityViolationException.class)
    public boolean saveScoreResultPart(UserPrincipal principal, MusicJob job, ScoreResult scoreResult) {
        return scoreDownloadHistoryService.saveScoreResultIfAuthenticated(principal, job, scoreResult);
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW, noRollbackFor = DataIntegrityViolationException.class)
    public boolean saveOutputPart(
            UserPrincipal principal,
            MusicJob job,
            String outputKey,
            String objectUrl,
            String thumbnailUrl
    ) {
        return scoreDownloadHistoryService.saveOutputPartIfAuthenticated(
                principal,
                job,
                outputKey,
                objectUrl,
                thumbnailUrl
        );
    }
}
