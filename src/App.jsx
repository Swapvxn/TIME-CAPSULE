import { useEffect, useRef, useState } from 'react'
import { ethers } from 'ethers'
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import './App.css'

function App() {
  const navigate = useNavigate()
  const location = useLocation()

  const providerRef = useRef(null)
  const signerRef = useRef(null)
  const contractRef = useRef(null)

  const [message, setMessage] = useState('')
  const [unlockTime, setUnlockTime] = useState('')
  const [secretIdInput, setSecretIdInput] = useState('')

  const [isConnecting, setIsConnecting] = useState(false)
  const [isStoring, setIsStoring] = useState(false)
  const [isRevealing, setIsRevealing] = useState(false)
  const [isConnected, setIsConnected] = useState(false)

  const [walletText, setWalletText] = useState('Wallet Address: Not connected')
  const [walletType, setWalletType] = useState('')

  const [storeText, setStoreText] = useState('Status: Ready to store secret.')
  const [storeType, setStoreType] = useState('')

  const [storeIdText, setStoreIdText] = useState('Secret ID will appear here after storing.')
  const [storeIdType, setStoreIdType] = useState('')

  const [revealText, setRevealText] = useState('Output: Waiting to reveal secret.')
  const [revealType, setRevealType] = useState('')

  const CONTRACT_ADDRESS = '0xCc251C805a715Bd64514ac41bA18440499dA18fB'
  const ABI = [
    'function store(string,uint) payable',
    'function reveal(uint) view returns (string)',
    'function id() view returns (uint)',
  ]

  const hasValidContractAddress = () => ethers.isAddress(CONTRACT_ADDRESS)

  const getStoredIdMap = () => {
    try {
      const raw = localStorage.getItem('secretIdMap')
      return raw ? JSON.parse(raw) : {}
    } catch {
      return {}
    }
  }

  const saveIdMapping = (referenceId, chainId) => {
    const current = getStoredIdMap()
    current[referenceId] = chainId
    localStorage.setItem('secretIdMap', JSON.stringify(current))
  }

  const resolveInputToChainId = (rawInput) => {
    const trimmed = rawInput.trim()
    const numericId = Number(trimmed)

    if (!Number.isNaN(numericId) && Number.isInteger(numericId) && numericId >= 0) {
      return numericId
    }

    const idMap = getStoredIdMap()
    const mappedId = idMap[trimmed]
    if (mappedId === undefined) {
      return null
    }

    const parsedMappedId = Number(mappedId)
    if (Number.isNaN(parsedMappedId) || !Number.isInteger(parsedMappedId) || parsedMappedId < 0) {
      return null
    }

    return parsedMappedId
  }

  const generateReferenceId = () => {
    const prefix = 'SEC-'
    if (window.crypto?.getRandomValues) {
      const randomBytes = new Uint8Array(5)
      window.crypto.getRandomValues(randomBytes)
      const token = Array.from(randomBytes, (value) => value.toString(36).padStart(2, '0'))
        .join('')
        .slice(0, 8)
        .toUpperCase()
      return `${prefix}${token}`
    }

    return `${prefix}${Math.random().toString(36).slice(2, 10).toUpperCase()}`
  }

  const initContract = () => {
    if (!signerRef.current || !hasValidContractAddress()) {
      contractRef.current = null
      return
    }

    contractRef.current = new ethers.Contract(CONTRACT_ADDRESS, ABI, signerRef.current)
  }

  const connectWallet = async () => {
    if (!window.ethereum) {
      setWalletText('Wallet Address: MetaMask is not installed.')
      setWalletType('msg-error')
      setIsConnected(false)
      return
    }

    try {
      setIsConnecting(true)
      setWalletText('Wallet Address: Connecting to MetaMask...')
      setWalletType('msg-loading')

      providerRef.current = new ethers.BrowserProvider(window.ethereum)
      await window.ethereum.request({ method: 'eth_requestAccounts' })
      signerRef.current = await providerRef.current.getSigner()
      initContract()

      const address = await signerRef.current.getAddress()
      setWalletText(`Wallet Address: ${address}`)
      setWalletType('msg-success')
      setIsConnected(true)

      if (location.pathname !== '/dashboard') {
        navigate('/dashboard')
      }

      if (!hasValidContractAddress()) {
        setStoreText('Status: Set a valid CONTRACT_ADDRESS to enable store.')
        setStoreType('msg-error')
        setRevealText('Output: Set a valid CONTRACT_ADDRESS to enable reveal.')
        setRevealType('msg-error')
      }
    } catch (error) {
      setWalletText('Wallet Address: Connection failed. Please try again.')
      setWalletType('msg-error')
      setIsConnected(false)
      console.error('Error connecting wallet:', error)
    } finally {
      setIsConnecting(false)
    }
  }

  const storeSecret = async () => {
    const unlockTimestamp = Math.floor(new Date(unlockTime).getTime() / 1000)
    const nowTimestamp = Math.floor(Date.now() / 1000)

    if (!message.trim() || !unlockTime || Number.isNaN(unlockTimestamp) || unlockTimestamp <= nowTimestamp) {
      setStoreText('Status: Please enter a valid message and unlock time.')
      setStoreType('msg-error')
      setStoreIdText('Secret ID will appear here after storing.')
      setStoreIdType('msg-error')
      return
    }

    if (!contractRef.current) {
      setStoreText('Status: Please connect your wallet first.')
      setStoreType('msg-error')
      setStoreIdText('Secret ID will appear here after storing.')
      setStoreIdType('msg-error')
      return
    }

    try {
      setIsStoring(true)
      setStoreText('Storing on blockchain...')
      setStoreType('msg-loading')
      setStoreIdText('Generating your secret ID...')
      setStoreIdType('msg-loading')

      const nextSecretId = await contractRef.current.id()
      const referenceId = generateReferenceId()
      const tx = await contractRef.current.store(message.trim(), unlockTimestamp, {
        value: ethers.parseEther('0.001'),
      })

      setStoreText('Waiting for confirmation...')
      setStoreType('msg-loading')
      await tx.wait()
      saveIdMapping(referenceId, nextSecretId.toString())

      setStoreText('Secret stored successfully.')
      setStoreType('msg-success')
      setStoreIdText(`Secret stored! Your ID is: ${referenceId} (On-chain ID: ${nextSecretId.toString()})`)
      setStoreIdType('msg-success')
    } catch (error) {
      setStoreText('Status: Failed to store secret. Please try again.')
      setStoreType('msg-error')
      setStoreIdText('Could not generate ID. Please try again.')
      setStoreIdType('msg-error')
      console.error('Error storing secret:', error)
    } finally {
      setIsStoring(false)
    }
  }

  const revealSecret = async () => {
    const id = resolveInputToChainId(secretIdInput)

    if (!secretIdInput.trim() || id === null) {
      setRevealText('Output: Please enter a valid on-chain ID or saved reference ID.')
      setRevealType('msg-error')
      return
    }

    if (!contractRef.current) {
      setRevealText('Output: Please connect your wallet first.')
      setRevealType('msg-error')
      return
    }

    try {
      setIsRevealing(true)
      setRevealText('Revealing from blockchain...')
      setRevealType('msg-loading')

      const secret = await contractRef.current.reveal(id)
      setRevealText(secret)
      setRevealType('msg-success')
    } catch (error) {
      setRevealText('Secret is still locked or unavailable. Please try again later.')
      setRevealType('msg-error')
      console.error('Error revealing secret:', error)
    } finally {
      setIsRevealing(false)
    }
  }

  useEffect(() => {
    if (!window.ethereum) {
      return
    }

    const handleAccountsChanged = async (accounts) => {
      if (!accounts || accounts.length === 0) {
        providerRef.current = null
        signerRef.current = null
        contractRef.current = null
        setWalletText('Wallet Address: Not connected')
        setWalletType('msg-error')
        setIsConnected(false)
        return
      }

      try {
        if (!providerRef.current) {
          providerRef.current = new ethers.BrowserProvider(window.ethereum)
        }

        signerRef.current = await providerRef.current.getSigner()
        initContract()

        const address = await signerRef.current.getAddress()
        setWalletText(`Wallet Address: ${address}`)
        setWalletType('msg-success')
        setIsConnected(true)
      } catch (error) {
        setWalletText('Wallet Address: Failed to refresh account.')
        setWalletType('msg-error')
        setIsConnected(false)
        console.error('Error updating account:', error)
      }
    }

    window.ethereum.on('accountsChanged', handleAccountsChanged)

    return () => {
      if (window.ethereum?.removeListener) {
        window.ethereum.removeListener('accountsChanged', handleAccountsChanged)
      }
    }
  }, [])

  useEffect(() => {
    if (isConnected && location.pathname === '/') {
      navigate('/dashboard')
    }
  }, [isConnected, location.pathname, navigate])

  return (
    <div className="app-shell fade-in">
      <div className="bg-glow bg-glow-one" />
      <div className="bg-glow bg-glow-two" />
      <Routes>
        <Route
          path="/"
          element={
            <main className="landing-container">
              <section className="landing-card">
                <p className="landing-kicker">TIME-LOCKED • PRIVATE • SIMPLE</p>
                <h1 className="title">Time Capsule</h1>
                <p className="subtitle">Write something now. Reveal it later.</p>
                <p className="landing-copy">
                  A calm and simple space to save private notes on-chain and unlock them when the time feels right.
                </p>
                <div className="feature-grid">
                  <div className="feature-item">
                    <p className="feature-title">Time-Locked</p>
                    <p className="feature-text">Only reveal after your selected unlock timestamp.</p>
                  </div>
                  <div className="feature-item">
                    <p className="feature-title">Reference ID</p>
                    <p className="feature-text">Get a random string ID to quickly find saved secrets.</p>
                  </div>
                  <div className="feature-item">
                    <p className="feature-title">Wallet Native</p>
                    <p className="feature-text">Connect MetaMask and interact directly on-chain.</p>
                  </div>
                </div>
                <div className="landing-actions">
                  <Link to="/dashboard" className="cta-link">
                    Enter Dashboard
                  </Link>
                </div>
              </section>
            </main>
          }
        />
        <Route
          path="/dashboard"
          element={
            <main className="container">
              <header className="header">
                <div>
                    <h1 className="title">Time Capsule</h1>
                    <p className="subtitle">Write something now. Reveal it later.</p>
                </div>
                <Link to="/" className="back-link">
                  Landing Page
                </Link>
              </header>

                <div className="meta-row">
                  <span className="meta-chip">0.001 ETH store fee</span>
                  <span className="meta-chip">Pastel Mode</span>
                  <span className="meta-chip">Secure On-Chain</span>
                </div>

              <section className="section">
                <h2 className="section-title">Wallet</h2>
                  <p className="section-subtitle">Connect once to enable storing and revealing secrets.</p>
                <div className="stack">
                  <button
                    type="button"
                    onClick={connectWallet}
                    disabled={isConnecting || isConnected}
                    className={isConnected ? 'connected-btn' : ''}
                  >
                    {isConnecting ? 'Connecting...' : isConnected ? 'Connected' : 'Connect Wallet'}
                  </button>
                  <div className="wallet-row">
                    <span className={`status-dot ${isConnected ? 'dot-on' : 'dot-off'}`} />
                    <span className="wallet-status">{isConnected ? 'Connected' : 'Not connected'}</span>
                  </div>
                  <p className={`output wallet-pill ${walletType}`}>{walletText}</p>
                </div>
              </section>

              <section className="section">
                <h2 className="section-title">Store Secret</h2>
                  <p className="section-subtitle">Create a private entry and set when it becomes revealable.</p>
                <div className="stack">
                  <label htmlFor="secret-message">Secret Message</label>
                  <textarea
                    id="secret-message"
                    placeholder="Write your secret message..."
                    value={message}
                    onChange={(event) => setMessage(event.target.value)}
                  />

                  <label htmlFor="unlock-time">Unlock Time</label>
                  <input
                    id="unlock-time"
                    type="datetime-local"
                    value={unlockTime}
                    onChange={(event) => setUnlockTime(event.target.value)}
                  />
                  <p className="hint-text">Set a future timestamp to unlock.</p>
                    <p className="hint-text">A small network fee of 0.001 ETH is sent while storing.</p>

                  <button type="button" onClick={storeSecret} disabled={isStoring}>
                    {isStoring ? 'Processing...' : 'Store Secret'}
                  </button>

                  <p className={`output ${storeType}`}>{storeText}</p>
                  <p className={`output id-message ${storeIdType}`}>{storeIdText}</p>
                </div>
              </section>

              <section className="section">
                <h2 className="section-title">Reveal Secret</h2>
                  <p className="section-subtitle">Use numeric ID or saved reference ID to fetch your secret.</p>
                <div className="stack">
                  <label htmlFor="secret-id">Secret ID</label>
                  <input
                    id="secret-id"
                    type="text"
                    placeholder="Enter on-chain ID or reference ID (SEC-XXXX...)"
                    value={secretIdInput}
                    onChange={(event) => setSecretIdInput(event.target.value)}
                  />
                    <p className="hint-text">You can reveal with either a numeric on-chain ID or your saved reference ID.</p>

                  <button type="button" onClick={revealSecret} disabled={isRevealing}>
                    {isRevealing ? 'Revealing...' : 'Reveal Secret'}
                  </button>

                  <p className={`output reveal-bubble ${revealType}`}>{revealText}</p>
                </div>
              </section>
            </main>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
  )
}

export default App
