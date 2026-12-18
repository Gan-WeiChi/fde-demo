import { FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import { apiCreateItem, apiDeleteItem, apiListItems, apiUpdateItem } from '../api'
import type { Item } from '../types'

interface Props {
  onLogout: () => void
}

type Editing = { mode: 'create' } | { mode: 'edit'; item: Item } | null

export default function Dashboard({ onLogout }: Props) {
  const [items, setItems] = useState<Item[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<Editing>(null)

  // 搜索：输入框即时变化，防抖 400ms 后才真正发起服务端查询
  const [keyword, setKeyword] = useState('')
  const [query, setQuery] = useState('')
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  function handleKeywordChange(value: string) {
    setKeyword(value)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => {
      setPage(1) // 搜索条件变了回到第一页
      setQuery(value.trim())
    }, 400)
  }

  const PAGE_SIZE = 20
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  const refresh = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await apiListItems(page, query)
      setItems(res.data)
      setTotal(res.total)
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }, [page, query])

  useEffect(() => {
    void refresh()
  }, [refresh])

  async function handleDelete(item: Item) {
    if (!window.confirm(`确认删除「${item.name}」？`)) return
    try {
      await apiDeleteItem(item.id)
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败')
    }
  }

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">管理后台的系统</div>
        <nav>
          <a className="nav-item active" href="#">数据管理</a>
        </nav>
        <button className="logout" onClick={onLogout} type="button">
          退出登录
        </button>
      </aside>

      <main className="content">
        <header className="toolbar">
          <h2>数据管理</h2>
          <div className="toolbar-right">
            <input
              className="search"
              placeholder="按名称 / 代码搜索（服务端查询）"
              value={keyword}
              onChange={(e) => handleKeywordChange(e.target.value)}
            />
            <button className="btn primary" onClick={() => setEditing({ mode: 'create' })} type="button">
              + 新增
            </button>
          </div>
        </header>

        {error && <p className="banner err">{error}</p>}
        {loading && <p className="banner">加载中…</p>}

        {!loading && (
          <>
            <table className="table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>名称</th>
                  <th>代码</th>
                  <th>创建时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {items.length === 0 && (
                  <tr>
                    <td colSpan={5} className="empty">暂无数据</td>
                  </tr>
                )}
                {items.map((it) => (
                  <tr key={it.id}>
                    <td>{it.id}</td>
                    <td>{it.name}</td>
                    <td>{it.code}</td>
                    <td>{new Date(it.created_at).toLocaleString('zh-CN')}</td>
                    <td>
                      <button className="btn small" onClick={() => setEditing({ mode: 'edit', item: it })} type="button">
                        编辑
                      </button>
                      <button className="btn small danger" onClick={() => void handleDelete(it)} type="button">
                        删除
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <footer className="pager">
              <span className="pager-info">
                共 {total} 条 · 第 {page} / {totalPages} 页
              </span>
              <div className="pager-btns">
                <button
                  className="btn small"
                  disabled={page <= 1}
                  onClick={() => setPage(1)}
                  type="button"
                >
                  首页
                </button>
                <button
                  className="btn small"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  type="button"
                >
                  上一页
                </button>
                <button
                  className="btn small"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  type="button"
                >
                  下一页
                </button>
                <button
                  className="btn small"
                  disabled={page >= totalPages}
                  onClick={() => setPage(totalPages)}
                  type="button"
                >
                  末页
                </button>
              </div>
            </footer>
          </>
        )}

        {editing && (
          <EditModal
            editing={editing}
            onClose={() => setEditing(null)}
            onSaved={async () => {
              setEditing(null)
              await refresh()
            }}
          />
        )}
      </main>
    </div>
  )
}

function EditModal({
  editing,
  onClose,
  onSaved,
}: {
  editing: Exclude<Editing, null>
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const isEdit = editing.mode === 'edit'
  const [name, setName] = useState(isEdit ? editing.item.name : '')
  const [code, setCode] = useState(isEdit ? editing.item.code : '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function handleSave(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) {
      setError('名称必填')
      return
    }
    setSaving(true)
    setError('')
    try {
      if (isEdit) {
        await apiUpdateItem(editing.item.id, name.trim(), code.trim())
      } else {
        await apiCreateItem(name.trim(), code.trim())
      }
      await onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>{isEdit ? '编辑数据' : '新增数据'}</h3>
        <form onSubmit={handleSave}>
          <label className="field">
            <span>名称（必填）</span>
            <input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </label>
          <label className="field">
            <span>代码（选填）</span>
            <input value={code} onChange={(e) => setCode(e.target.value)} />
          </label>
          {error && <p className="hint err">{error}</p>}
          <div className="modal-actions">
            <button className="btn" onClick={onClose} type="button">取消</button>
            <button className="btn primary" type="submit" disabled={saving}>
              {saving ? '保存中…' : '保存'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
