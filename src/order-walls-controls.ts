import {
  DEFAULT_ORDER_WALLS_SETTINGS,
  orderWallMarket,
  orderWallValueAt,
  orderWallValuePointAt,
  orderWallsSettings,
  type OrderWallHit,
  type OrderWallStatus,
  type OrderWallsSettings,
} from './feed/order-walls';
import type { Series } from './feed/protocol';
import { instrumentLabel } from './feed/protocol';

/** Native settings and status for the chart's one Order Walls instance. */
export class OrderWallsControls {
  readonly notice = document.createElement('div');
  private noticeText = document.createElement('div');
  private noticeLines = [document.createElement('span'), document.createElement('span')];
  private current: OrderWallsSettings = { ...DEFAULT_ORDER_WALLS_SETTINGS };
  private status?: OrderWallStatus;
  private supported = false;
  private currentMarket?: 'spot' | 'perpetual';
  private sourceLabel = 'Binance BTCUSDT';
  private noticeAllowed = false;
  private resumeHistoryButton = document.createElement('button');

  constructor(private retryHistory: () => void, signal: AbortSignal) {
    this.notice.className = 'order-walls-notice'; this.noticeText.className = 'order-walls-notice-text';
    this.noticeText.append(...this.noticeLines); this.notice.append(this.noticeText);
    this.notice.setAttribute('role', 'status'); this.notice.setAttribute('aria-live', 'polite');
    this.resumeHistoryButton.type = 'button'; this.resumeHistoryButton.className = 'order-walls-history-retry';
    this.resumeHistoryButton.textContent = 'Resume history'; this.resumeHistoryButton.setAttribute('aria-label', 'Resume Order Walls history');
    this.resumeHistoryButton.addEventListener('click', event => { event.stopPropagation(); this.retryHistory(); }, { signal });
  }

  sync(settings: OrderWallsSettings, supported: boolean, attached = true, visible = true, series?: Series) {
    this.current = orderWallsSettings(settings); this.supported = supported;
    this.currentMarket = series ? orderWallMarket(series) === 'binance-spot' ? 'spot' : 'perpetual' : undefined;
    if(series)this.sourceLabel=instrumentLabel(series);
    this.noticeAllowed = attached && visible;
    this.renderStatus();
  }

  setStatus(status?: OrderWallStatus) { this.status = status; this.renderStatus(); }

  private renderStatus() {
    let message = '';
    let canResumeHistory = false;
    if (!this.supported) {
      this.notice.dataset.state = 'unavailable';
      message = 'Order-book data unavailable for this market. Use Binance BTCUSDT.';
    } else if (!this.status) {
      this.notice.dataset.state = 'loading'; message = 'Waiting for order-book data…';
    } else {
      const status = this.status, replayPending = status.replay && status.replay.through < status.replay.to;
      this.notice.dataset.state = status.state;
      if (status.archive) {
        const archive = status.archive;
        canResumeHistory = this.noticeAllowed && this.supported && this.current.mode === 'top-levels'
          && archive.market === this.currentMarket && archive.state === 'partial'
          && archive.requestComplete === false && (archive.resumeAfter !== undefined || archive.retryable === true);
        const live = status.currentSubscribed === false ? 'Historical view' : status.state === 'live' ? `Live · confirmed ${archiveTime(status.lastConfirmedAt)}`
          : status.state === 'stale' ? `Live stale · last confirmed ${archiveTime(status.lastConfirmedAt)}`
          : status.state === 'gap' ? 'Live has a continuity gap' : `Live ${status.state}`;
        const exactness = archive.exact ? 'exact profile' : archive.state === 'unavailable' || archive.profileStatus === 'unavailable'
          ? 'profile unavailable' : 'checking profile';
        const backend = archive.profileStatus && archive.profileStatus !== 'ready' ? ` · backend ${archive.profileStatus}` : '';
        const line1 = `${live} · history ${archive.state}${backend} · ${exactness} · Top ${archive.requestedTopN}/side · ±${archive.requestedBandPercent}%`;
        const availableFrom = archive.availableFrom ?? archive.from;
        const confirmedTo = archive.confirmedTo ?? status.lastConfirmedAt;
        const historyRange = `${archiveTime(availableFrom)}–${archiveTime(confirmedTo)}`;
        const band = observedBandCoverage(status, archive.midpoint, archive.requestedBandPercent);
        const gaps = archive.gaps.length ? ` · ${archive.gaps.length} gap${archive.gaps.length === 1 ? '' : 's'}` : '';
        const eligible = archive.eligibleTo === undefined ? '' : ` · eligible through ${archiveTime(archive.eligibleTo)}`;
        const loaded = archive.residentRanges ? ` · resident ${archive.residentRanges.length} interval${archive.residentRanges.length===1?'':'s'}${archive.unloadedRanges?.length?` · ${archive.unloadedRanges.length} unloaded interval${archive.unloadedRanges.length===1?'':'s'}`:''}` : archive.loadedThrough === undefined ? '' : ` · loaded through ${archiveTime(archive.loadedThrough)}${archive.loadedFrom===undefined?'':` (from ${archiveTime(archive.loadedFrom)})`}`;
        const detail = `History ${historyRange} UTC · requested ${archiveTime(archive.from)}–${archiveTime(archive.to)}${eligible}${loaded} · observed band ${band}${gaps}`;
        const reason = archive.reason ?? status.message;
        message = `${line1}\n${detail}${reason && (archive.state === 'partial' || archive.state === 'unavailable') ? ` · ${reason}` : ''}`;
      } else if (replayPending) message = status.provisional
        ? 'Loading earlier order history. Current order sizes are still updating.' : 'Loading earlier order history…';
      else if (status.state === 'loading') message = 'Waiting for order-book data…';
      else if (status.state === 'stale') message = 'Updates paused.';
      else if (status.state === 'unavailable') message = 'Order-book data unavailable.';
      else if (status.coverage?.partial || status.rankingScope?.partial || status.bookScope && (!status.bookScope.bidComplete || !status.bookScope.askComplete)) message = 'Some order-book data is missing.';
      else if (status.valueHistoryLimited || status.episodeHistoryLimited) message = 'Some earlier order history is unavailable.';
      else if (status.provisional) message = 'Order sizes are still updating.';
    }
    const lines = message.split('\n');
    this.noticeLines.forEach((line, index) => { const text = lines[index] ?? ''; if (line.textContent !== text) line.textContent = text; });
    if (canResumeHistory && this.resumeHistoryButton.parentElement !== this.notice) this.notice.append(this.resumeHistoryButton);
    else if (!canResumeHistory) this.resumeHistoryButton.remove();
    this.notice.title = message+(this.status?.archive?.residentRanges?`\nResident: ${this.status.archive.residentRanges.map(range=>`${archiveTime(range.from)}–${archiveTime(range.to)}`).join(', ')}\nUnloaded: ${this.status.archive.unloadedRanges?.map(range=>`${archiveTime(range.from)}–${archiveTime(range.to)}`).join(', ')||'none'}`:'');
    // Background loading/coverage changes must not resize every chart canvas.
    // Reserve this two-line slot while the indicator is attached and visible.
    this.notice.hidden = !this.noticeAllowed;
  }

  tooltip(hit: OrderWallHit, series: Series, sourceStatus?: OrderWallStatus, now = Date.now()) {
    const segment = hit.segment;
    const lastConfirmed = segment.start + segment.durationMs;
    const age = Math.max(0, now - lastConfirmed);
    const coverage = segment.scopePartial ? 'partial book scope' : sourceStatus?.coverage?.complete ? 'complete history window' : sourceStatus?.coverage?.partial ? 'partial history window' : 'observed book';
    const currentState = sourceStatus?.state && sourceStatus.state !== 'live' ? ` · feed ${sourceStatus.state}` : '';
    const observedValue = orderWallValueAt(segment, hit.at);
    const valueText = observedValue === null
      ? `Historical notional unavailable${segment.valueRunsTruncated ? ' · earlier value history was evicted' : ' · no observation at this time'}`
      : `Resting notional $${money(observedValue)} at ${utc(hit.at)} UTC`;
    const point=orderWallValuePointAt(segment,hit.at);
    const strengthText = segment.detectionMode==='top-levels' ? ` · ${point?.rank ? `observed rank #${point.rank}` : 'outside selected ranks'}${point?.quantity!==undefined ? ` · ${point.quantity.toLocaleString('en-US',{maximumFractionDigits:8})} BTC` : ''}` : typeof hit.percentile !== 'number' ? ' · historical rank unavailable' : ` · p${hit.percentile.toFixed(1)} at that time`;
    if(segment.presentationKind==='current-snapshot')return `${segment.side.toUpperCase()} selected Top Level · ${instrumentLabel(series)}\n$${price(hit.priceLow)} · ${segment.scopePartial?'partial book scope':'observed book'}${currentState}\n${valueText}${strengthText}\nSelected snapshot ${utc(segment.start)} UTC · ${ageText(age)} ago`;
    const ownership=segment.residentRange?`\nValidated interval ${utc(segment.residentRange.from)}–${utc(segment.residentRange.to)} UTC · episode statistics retain this source scope`:'';
    const startText = segment.startKnown ? `Observed from ${utc(segment.start)} UTC` : `Observed since ${utc(segment.start)} UTC · start unknown`;
    const spanText = `${segment.startKnown ? 'Duration' : 'Observed span'} ${durationText(segment.durationMs)}`;
    const endText = segment.end === null
      ? `Active through last confirmation ${utc(lastConfirmed)} UTC`
      : segment.endKnown
        ? `Observed exit ${utc(segment.end)} UTC${segment.endReason === 'removed' ? ' · level removed · observed zero resting quantity; cause unknown' : segment.endReason === 'below-threshold' ? ' · below threshold' : segment.endReason === 'rank-exit' ? ' · rank exit; liquidity may remain' : segment.endReason === 'out-of-range' ? ' · left search range; liquidity may remain' : segment.endReason === 'below-minimum' ? ' · below minimum; liquidity may remain' : ''}`
        : `Censored at last confirmed ${utc(segment.end)} UTC${segment.censoredReason ? ` · ${segment.censoredReason}` : ''}`;
    return `${segment.side.toUpperCase()} ${segment.detectionMode==='top-levels'?'Top Level':'wall'} · ${instrumentLabel(series)}\n$${price(hit.priceLow)}${this.current.aggregation==='native'?'':`–$${price(hit.priceHigh)}`} · ${coverage}${currentState}\n${valueText}${strengthText}\n${startText} · ${spanText}\n${endText}\nLast confirmed ${utc(lastConfirmed)} UTC · ${ageText(age)} ago${ownership}`;
  }

  dispose() { this.notice.remove(); }
}

function price(value: number) { return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function money(value: number) { return value.toLocaleString('en-US', { maximumFractionDigits: 0 }); }
function utc(ms: number) { return new Date(ms).toISOString().replace('T', ' ').slice(0, 23); }
function durationText(ms: number) {
  if (!Number.isFinite(ms) || ms < 0) return 'unknown duration';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  if (ms < 3_600_000) return `${(ms / 60_000).toFixed(1)} min`;
  return `${(ms / 3_600_000).toFixed(1)} h`;
}
function ageText(ms: number) {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`;
  if (ms < 60_000) return `${Math.floor(ms / 1000)} s`;
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)} min`;
  return `${Math.floor(ms / 3_600_000)} h`;
}

function archiveTime(value?: number | null) {
  if (!Number.isFinite(value) || !value) return 'pending';
  return new Date(value!).toISOString().slice(5, 16).replace('T', ' ');
}

function observedBandCoverage(status: OrderWallStatus, rawMidpoint?: string | null, bandPercent = 0) {
  const midpoint = Number(rawMidpoint), scope = status.bookScope;
  if (!(midpoint > 0) || !scope || !(bandPercent > 0)) return 'unknown';
  const side = (complete: boolean, edge: number | undefined, available: number) => {
    if (complete) return '100%';
    if (!Number.isFinite(edge)) return 'unknown';
    const covered = Math.max(0, Math.min(100, (available / (midpoint * bandPercent / 100)) * 100));
    return `${covered.toFixed(0)}%`;
  };
  const bids = side(scope.bidComplete, scope.bidFloor, midpoint - (scope.bidFloor ?? midpoint));
  const asks = side(scope.askComplete, scope.askCeiling, (scope.askCeiling ?? midpoint) - midpoint);
  return `bid ${bids}, ask ${asks}`;
}
