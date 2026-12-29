import { InMemoryScanQueue } from './in-memory-scan-queue'
import { describeScanQueueContract } from './scan-queue-contract'

describeScanQueueContract('InMemoryScanQueue', () => new InMemoryScanQueue())
