import type { StudioJob } from '../../shared/studio.ts'
import { direction, palettes, places, referenceImage, type Reference, type Shot } from '../../shared/video.ts'
import type { Studio } from './useStudio.ts'

const referenceNames: Record<Reference, string> = {
  shot: '镜头参考图',
  cast: '角色参考图',
  location: '场景参考图',
  none: '不发送参考图',
}
const phases: Record<StudioJob['phase'], string> = {
  queued: '排队中',
  running: '处理中',
  checking: '核验中',
  ready: '已完成',
  failed: '失败',
  cancelled: '已取消',
  unknown: '结果未知',
}

function record(value: unknown) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function nodeInputs(graph: Record<string, unknown>, id: string, type: string) {
  const node = record(graph[id])
  return node?.class_type === type ? record(node.inputs) : undefined
}

function referenceKind(value: unknown): Reference | undefined {
  if (value === 'shot' || value === 'cast' || value === 'location' || value === 'none') return value
}

function verifiedWan(job: StudioJob, request: Record<string, unknown>) {
  const original = job.retryOf ?? job.id
  if (job.phase !== 'ready' || job.external !== original || request.model !== 'Wan2.2-TI2V-5B')
    return false
  const graph = record(record(job.output)?.graph)
  if (!graph) return false
  const latent = nodeInputs(graph, '7', 'Wan22ImageToVideoLatent')
  const reference = referenceKind(request.reference)
  if (!latent || !reference) return false
  const matchesReference = reference === 'none'
    ? request.image === undefined && latent.start_image === undefined
    : typeof request.image === 'string' &&
      !!latent.start_image &&
      nodeInputs(graph, '12', 'LoadImage')?.image === original + '.png'
  // runWan already compares the entire graph with the original task's service history.
  // Check that the retained workflow belongs to this request and corroborates the displayed values.
  return (
    matchesReference &&
    nodeInputs(graph, '11', 'SaveVideo')?.filename_prefix === 'taichu-' + original &&
    nodeInputs(graph, '1', 'UNETLoader')?.unet_name === 'wan2.2_ti2v_5B_fp16.safetensors' &&
    typeof request.prompt === 'string' &&
    nodeInputs(graph, '4', 'CLIPTextEncode')?.text === request.prompt &&
    typeof request.width === 'number' && latent.width === request.width &&
    typeof request.height === 'number' && latent.height === request.height &&
    typeof request.seed === 'number' && nodeInputs(graph, '8', 'KSampler')?.seed === request.seed
  )
}

function assetName(studio: Studio, id: string) {
  return studio.state?.assets.find((asset) => asset.id === id)?.name ?? '素材未找到 · ' + id
}

function savedReference(studio: Studio, request: Record<string, unknown>) {
  const kind = referenceKind(request.reference)
  const image = typeof request.image === 'string'
    ? request.image
    : !kind && typeof request.reference === 'string' ? request.reference : undefined
  if (image) return [kind && referenceNames[kind], assetName(studio, image)].filter(Boolean).join(' · ')
  if (kind === 'none') return '无参考图'
  return kind ? referenceNames[kind] + ' · 未保留素材编号' : '未记录'
}

function InputLine({ label, value }: { label: string; value: string }) {
  return <span className="cut" title={value}><b>{label}</b> · {value}</span>
}

function SavedInputs({ studio, receipt }: { studio: Studio; receipt: StudioJob }) {
  const request = record(receipt.recipe?.request)
  const wan = receipt.provider === 'Wan'
  const graph = wan ? record(record(receipt.output)?.graph) : undefined
  const verified = wan && !!request && verifiedWan(receipt, request)
  const prompt = request?.prompt
  const size = typeof request?.width === 'number' && typeof request.height === 'number'
    ? `${request.width} × ${request.height}`
    : '未记录'
  return (
    <details className="vp-take">
      <summary>本版生成输入 · {phases[receipt.phase]}</summary>
      <div className="vp-stack">
        <span>{receipt.label} · R{receipt.base} · {receipt.provider}</span>
        {receipt.detail && <span>{receipt.detail}</span>}
        {wan && (
          <span>
            {verified
              ? '已按原任务号核验生成请求'
              : receipt.phase !== 'ready'
                ? '尚无已核验的生成请求'
                : graph && request
                  ? '保留的工作流与计划参数未能对应'
                  : '旧记录缺少工作流或计划参数，无法核验'}
          </span>
        )}
        {request ? (
          <>
            <InputLine label="模型" value={typeof request.model === 'string' ? request.model : '未记录'} />
            <InputLine label="尺寸" value={size} />
            <InputLine label="种子" value={typeof request.seed === 'number' ? String(request.seed) : '未记录'} />
            <InputLine label="参考图" value={savedReference(studio, request)} />
            {typeof prompt === 'string' && <p>{prompt}</p>}
            <details>
              <summary>原始计划参数</summary>
              <pre>{JSON.stringify(request, null, 2)}</pre>
            </details>
          </>
        ) : <span>未保留本版请求参数。</span>}
        {typeof prompt !== 'string' && receipt.recipe?.brief && (
          <details>
            <summary>任务备注</summary>
            <p>{receipt.recipe.brief}</p>
          </details>
        )}
        <details>
          <summary>任务记录</summary>
          <p>任务号 · {receipt.id}</p>
          {receipt.external && <p>记录的服务任务号 · {receipt.external}</p>}
          {receipt.retryOf && <p>原任务号 · {receipt.retryOf}</p>}
          {graph && <pre>{JSON.stringify(graph, null, 2)}</pre>}
        </details>
      </div>
    </details>
  )
}

export function ShotInputs({
  studio,
  shot,
  receipt,
  reference = shot.reference ? 'shot' : 'none',
  showCurrent = true,
}: {
  studio: Studio
  shot: Shot
  receipt?: StudioJob
  reference?: Reference
  showCurrent?: boolean
}) {
  const history = receipt?.target === shot.id
    ? <SavedInputs key={receipt.id} studio={studio} receipt={receipt} />
    : undefined
  if (!showCurrent)
    return history ?? <div className="vp-take">本版生成输入 · 未找到绑定的生成回执</div>
  const { p } = studio
  if (!p) return history ?? null
  const location = p.locations.find((item) => item.id === shot.location)
  const cast = shot.cast.map((id) => p.cast.find((person) => person.id === id)?.name).filter(Boolean)
  const style = [p.style, p.palette && palettes[p.palette]].filter(Boolean).join(' · ')
  const scene = [
    location?.name,
    location?.description,
    shot.note?.scene,
    shot.blocking?.place && places[shot.blocking.place],
  ].filter(Boolean).join(' · ')
  const action = [shot.action || shot.start || shot.end, shot.prompt].filter(Boolean).join(' · ')
  const image = referenceImage(p, shot, reference)
  const selectedReference = reference === 'none'
    ? referenceNames.none
    : referenceNames[reference] + ' · ' + (image ? assetName(studio, image) : '当前未设置')
  const prompt = direction(p, shot).trim()
  return (
    <div className="vp-stack" key={shot.id}>
      <div className="vp-take">
        <div className="vp-stack">
          <strong>当前生成依据</strong>
          <InputLine label="画风" value={style || '未设置'} />
          <InputLine label="角色" value={cast.join('、') || '未设置'} />
          <InputLine label="场景" value={scene || '未设置'} />
          <InputLine label="动作与补充" value={action || '未填写'} />
          <InputLine label="参考图" value={selectedReference} />
          <details>
            <summary>Wan 请求的画面描述和首帧</summary>
            <p>{prompt || '当前没有画面描述。'}</p>
            <p>{selectedReference}</p>
            {image && <p>素材编号 · {image}</p>}
          </details>
        </div>
      </div>
      {history}
    </div>
  )
}
