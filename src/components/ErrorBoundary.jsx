import { Component } from 'react'

// 兜底：单个区块渲染出错时给出提示并保留其余页面，而不是整页白屏
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('渲染出错：', error, info?.componentStack)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div className="error-fallback" role="alert">
        <b>页面渲染出错</b>
        <div className="error-fallback-msg">{String(error?.message || error)}</div>
        <button type="button" onClick={() => this.setState({ error: null })}>
          重试
        </button>
      </div>
    )
  }
}
