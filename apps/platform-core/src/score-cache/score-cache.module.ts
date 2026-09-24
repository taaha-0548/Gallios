import { Module } from '@nestjs/common';
import { ScoreCacheService } from './score-cache.service';

@Module({
  providers: [ScoreCacheService],
  exports: [ScoreCacheService],
})
export class ScoreCacheModule {}
